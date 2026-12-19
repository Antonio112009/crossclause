// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readDraft } from "../../../src/lib/contract.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const browser = await chromium.launch()
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const active = page => page.locator(".outline-item[aria-current=location]")
const select = (page, heading) => page.getByRole("navigation", { name: "Document outline" })
  .getByRole("button", { name: new RegExp(heading + "$") }).click()

try {
  const view = { viewport: { width: 1440, height: 900 } }
  const owner = await browser.newPage(view)
  const reader = await browser.newPage(view)
  for (const page of [owner, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const organisation = owner.url()
  const scope = {
    organisationId: new URL(organisation).pathname.split("/")[2],
    actorId,
    projectId: randomUUID(),
    contractId: randomUUID(),
  }
  assert(await createProject(pool, scope, scope.projectId, "Position fixture project"))
  assert(await createContract(pool, scope, "Synthetic position draft"))
  const draft = readDraft(null)
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")
  const project = organisation + "/projects/" + scope.projectId
  const contract = project + "/contracts/" + scope.contractId
  const exact = contract + "?revision=2"
  const storageKey = "crossclause:tab-position:" + actorId + ":" + new URL(contract).pathname

  const inspectorKey = "crossclause:editor-appearance:" + actorId + ":inspector"
  const inspectorWidthKey = inspectorKey + ":width"
  const inspector = owner.locator(".inspector")
  const toggleInspector = owner.getByRole("button", { name: "Toggle inspector", exact: true })
  const resize = owner.getByRole("separator", { name: "Resize reference inspector", exact: true })
  const editor = owner.getByTestId("canvas").locator(".tiptap")
  const selection = () => editor.evaluate(node => {
    const { from, to } = node.editor.state.selection
    return { from, to }
  })
  await owner.goto(contract)
  await inspector.waitFor()
  await editor.locator(".clause-body p").first().click()
  const beforeResize = await selection()
  const outlineSize = owner.getByRole("separator", { name: "Resize document outline", exact: true })
  const outline = owner.locator(".outline-pane")
  assert.equal(await owner.locator(".brand").getAttribute("href"), "/workspace")
  assert.equal(new URL(await owner.locator(".project-crumb").getAttribute("href"), origin).href, project)
  await outlineSize.press("End")
  assert.equal((await outline.boundingBox()).width, 340)
  await outlineSize.press("Home")
  assert.equal((await outline.boundingBox()).width, 190)
  await outlineSize.press("Enter")
  await outlineSize.press("ArrowRight")
  assert.equal((await outline.boundingBox()).width, 236)
  await resize.press("Home")
  assert.equal(await resize.getAttribute("aria-valuenow"), "256")
  await resize.press("End")
  assert.equal(await resize.getAttribute("aria-valuenow"), "384")
  await resize.press("Enter")
  assert.equal(await resize.getAttribute("aria-valuenow"), "302")
  await resize.press("ArrowLeft")
  assert.equal(await resize.getAttribute("aria-valuenow"), "318")
  const handle = await resize.boundingBox()
  const x = handle.x + handle.width / 2
  const y = handle.y + handle.height / 2
  await owner.mouse.move(x, y)
  await owner.mouse.down()
  await owner.mouse.move(x - 24, y, { steps: 4 })
  await owner.mouse.up()
  await owner.waitForFunction(key => localStorage.getItem(key) === "342", inspectorWidthKey)
  assert.equal((await inspector.boundingBox()).width, 342)
  assert.deepEqual(await selection(), beforeResize)
  assert.equal((await readContract(pool, scope)).revision, 2)

  await owner.setViewportSize({ width: 768, height: 900 })
  await resize.waitFor({ state: "hidden" })
  await outlineSize.waitFor({ state: "hidden" })
  await toggleInspector.click()
  await inspector.waitFor()
  assert.equal((await inspector.boundingBox()).width, 335)
  await toggleInspector.click()
  await owner.setViewportSize({ width: 1440, height: 900 })
  await resize.waitFor()
  assert.equal((await inspector.boundingBox()).width, 342)
  await owner.reload()
  await owner.waitForFunction(() => document.querySelector('[aria-label="Resize reference inspector"]')?.getAttribute("aria-valuenow") === "342")
  assert.equal((await inspector.boundingBox()).width, 342)
  assert.equal((await outline.boundingBox()).width, 236)
  await outlineSize.press("Enter")
  assert.equal((await outline.boundingBox()).width, 220)
  await toggleInspector.click()
  await inspector.waitFor({ state: "hidden" })
  await owner.getByRole("button", { name: "Read", exact: true }).click()
  await toggleInspector.click()
  await inspector.waitFor()
  await owner.getByRole("button", { name: "Write", exact: true }).click()
  await inspector.waitFor({ state: "hidden" })
  await owner.reload()
  await owner.locator('.work-area[data-inspector="false"]').waitFor()
  assert.equal(await owner.evaluate(key => localStorage.getItem(key), inspectorKey), "hidden")
  await select(owner, "Term and termination")
  await owner.waitForFunction(key => localStorage.getItem(key) === "termination", storageKey)
  await owner.goto(exact)
  await select(owner, "Confidentiality")
  const exactKey = storageKey + "?revision=2"
  await owner.waitForFunction(key => localStorage.getItem(key) === "confidentiality", exactKey)
  await owner.reload()
  await active(owner).getByText("Confidentiality", { exact: true }).waitFor()
  await owner.goto(contract)
  await active(owner).getByText("Term and termination", { exact: true }).waitFor()
  assert.equal(await owner.getByTestId("canvas").locator(".tiptap").evaluate(node =>
    node.editor.state.selection.$head.node(1).attrs.id), "termination")
  await owner.goto(contract + "?clause=services")
  await active(owner).getByText("Scope of services", { exact: true }).waitFor()
  await owner.waitForFunction(key => localStorage.getItem(key) === "services", storageKey)
  const records = await owner.evaluate(keys => keys.map(key => [key, localStorage.getItem(key)]),
    [storageKey, exactKey, inspectorKey, inspectorWidthKey])

  await owner.goto(project + "/people")
  const invitee = { email: "position-reader@example.test", name: "Synthetic Position Reader", role: "reader", password }
  await registerColleague(owner, reader, invitee)
  await enrolFirstSession(reader, { origin, ...invitee })
  await reader.evaluate(entries => entries.forEach(([key, value]) => localStorage.setItem(key, value)), records)
  await reader.goto(contract)
  await reader.waitForFunction(href => Object.keys(localStorage).some(key => key.startsWith("crossclause:tab-position:") &&
    key.endsWith(href) && localStorage.getItem(key) === "definitions"), new URL(contract).pathname)
  await active(reader).getByText("Definitions", { exact: true }).waitFor()
  const readerInspector = reader.locator(".inspector")
  await readerInspector.waitFor()
  assert.equal((await readerInspector.boundingBox()).width, 302)
  assert.equal(await reader.evaluate(key => localStorage.getItem(key), storageKey), "services")

  const { services, ...clauses } = draft.clauses
  const updated = { order: draft.order.filter(id => id !== "services"), clauses }
  assert(services)
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 2, draft: updated })).status, "saved")
  await owner.goto(contract)
  await active(owner).getByText("Definitions", { exact: true }).waitFor()
  await owner.waitForFunction(key => localStorage.getItem(key) === "definitions", storageKey)
  assert.equal(await owner.evaluate(key => localStorage.getItem(key), exactKey), "confidentiality")
  assert.equal((await readContract(pool, scope)).revision, 3)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
