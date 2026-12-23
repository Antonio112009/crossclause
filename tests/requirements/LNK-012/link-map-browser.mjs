// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { chooseDocumentView, viewButton, viewMenu } from "../../browser/document-view.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const screenshots = process.env.CROSSCLAUSE_LINK_MAP_SCREENSHOTS
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (parent, name) => parent.getByRole("button", { name, exact: true })
const map = page => page.getByRole("region", { name: "Link map", exact: true })
const nodes = page => map(page).getByRole("list", { name: "Clauses on the map", exact: true })
const node = (page, title) => nodes(page).getByRole("button", { name: new RegExp(title) })
const panel = page => map(page).getByRole("complementary", { name: "Clause links", exact: true })
const steps = page => panel(page).getByRole("list", { name: "Steps in the chain", exact: true }).getByRole("heading").allTextContents()
const next = page => panel(page).getByRole("region", { name: "Refers to", exact: true })
const affected = page => panel(page).getByRole("region", { name: "Affected by a change", exact: true })
const capture = (page, name) => screenshots && page.screenshot({ path: `${screenshots}/${name}.png` })
const text = value => ({ type: "text", text: value })
const link = (target, attrs) => ({ type: "reference", attrs: { target, ...attrs } })
const paragraph = (...content) => ({ type: "paragraph", content })

try {
  const owner = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const reader = await browser.newPage({ viewport: { width: 390, height: 844 } })
  for (const page of [owner, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const scope = { organisationId: new URL(workspace).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Link map fixture"))
  assert(await createContract(pool, scope, "Synthetic linked agreement", { id: "sow", version: 1 }))
  const { draft } = await readContract(pool, scope)
  const [main, scopeOfWork, days, acceptance, fees] = draft.order
  const titles = { [main]: "Main agreement", [scopeOfWork]: "Scope", [days]: "Working days", [acceptance]: "Acceptance", [fees]: "Payment" }
  for (const id of draft.order) draft.clauses[id].content = [paragraph(text("Synthetic wording for this clause."))]
  for (const [id, title] of Object.entries(titles)) draft.clauses[id].attrs.title = title
  const removed = `clause-${randomUUID()}`
  draft.clauses[fees].content = [paragraph(text("The client pays within 30 days of "), link(acceptance, { wording: "acceptance" }),
    text(" for the work in "), link(scopeOfWork, { relationship: "obligation" }), text("."))]
  draft.clauses[acceptance].content = [paragraph(text("The client tests the work within five "), link(days, {
    wording: "working days", relationship: "definition" }), text("."))]
  draft.clauses[main].content = [paragraph(text("These terms prevail over "), link(removed, { relationship: "precedence", wording: "the old schedule" }), text("."))]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")
  const contract = `${workspace}/projects/${scope.projectId}/contracts/${scope.contractId}`

  await owner.goto(contract)
  const canvas = owner.getByTestId("canvas")
  const phrase = canvas.getByText(/The client pays within 30 days/)
  await phrase.click()
  await owner.locator(".outline-item[aria-current=location]").getByText("Payment", { exact: true }).waitFor()
  const position = () => canvas.evaluate(element => ({ scroll: element.scrollTop,
    selection: element.querySelector(".tiptap").editor.state.selection.toJSON() }))
  const before = await position()

  await chooseDocumentView(owner, "Link map")
  await map(owner).getByText(`${draft.order.length} clauses · 3 links`, { exact: true }).waitFor()
  assert.equal(await nodes(owner).getByRole("button").count(), draft.order.length)
  assert.equal(await map(owner).locator(".link-map-lines g").count(), 3)
  assert.deepEqual(await steps(owner), ["Payment"])
  await button(next(owner), "Clause 4 · Cross-reference Acceptance").click()
  await button(next(owner), "Clause 3 · Definition Working days").click()
  assert.deepEqual(await steps(owner), ["Payment", "Acceptance", "Working days"])
  assert.deepEqual(await panel(owner).locator("mark").allTextContents(), ["acceptance", "working days"])
  assert.equal(await map(owner).locator('.link-map-lines [data-state="chain"]').count(), 2)
  await next(owner).getByText("No further clauses to follow.", { exact: true }).waitFor()
  await affected(owner).getByRole("heading", { name: "A change here affects 2 clauses", exact: true }).waitFor()
  assert.deepEqual(await affected(owner).getByRole("button").allInnerTexts(), [
    "Clause 4 · Affected directly\nAcceptance", "Clause 5 · Affected indirectly\nPayment\nVia Acceptance",
  ])
  await node(owner, "Acceptance Affected directly").waitFor()
  await node(owner, "Payment Affected indirectly").waitFor()
  await capture(owner, "map")
  const branch = button(panel(owner), "Choose another branch from “Payment”")
  await owner.getByRole("button", { name: "Dark appearance", exact: true }).click()
  await owner.waitForFunction(element => getComputedStyle(element).color === "rgb(228, 236, 248)", await branch.elementHandle())
  await capture(owner, "map-dark")
  await owner.getByRole("button", { name: "Dark appearance", exact: true }).click()

  await branch.click()
  assert.deepEqual(await steps(owner), ["Payment"])
  assert.equal(await owner.evaluate(() => document.activeElement?.textContent), "Chain from “Payment”")
  await button(next(owner), "Clause 2 · Obligation dependency Scope").click()
  assert.deepEqual(await steps(owner), ["Payment", "Scope"])

  await node(owner, "Working days").focus()
  await owner.keyboard.press("Enter")
  await map(owner).getByRole("checkbox", { name: "Definition", exact: true }).uncheck()
  assert.equal(await map(owner).locator(".link-map-lines g").count(), 2)
  await affected(owner).getByText("This list includes every link type, whatever the filter.", { exact: true }).waitFor()
  assert.equal(await affected(owner).getByRole("button").count(), 2)
  await owner.keyboard.press("Tab")
  await node(owner, "Working days").focus()
  await owner.keyboard.press("ArrowDown")
  await owner.keyboard.press("Enter")
  assert.deepEqual(await steps(owner), ["Acceptance"])
  await next(owner).getByText("No further clauses to follow.", { exact: true }).waitFor()

  await button(map(owner), "Back to the text").click()
  await viewButton(owner, "Write").waitFor()
  assert.deepEqual(await position(), before)
  await owner.waitForFunction(() => document.activeElement?.classList.contains("tiptap"))
  assert.equal((await readContract(pool, scope)).revision, 2)

  const inspector = owner.getByRole("complementary", { name: "Reference inspector", exact: true })
  await button(inspector, "Show on link map").click()
  await owner.waitForFunction(() => document.activeElement?.closest(".link-map-nodes") && document.activeElement.getAttribute("aria-current") === "true")
  assert.deepEqual(await steps(owner), ["Payment"])
  assert(await owner.getByRole("button", { name: "Toggle inspector" }).isDisabled())
  await map(owner).getByText("1 link leads to a removed clause. Open the clause to choose a new destination.", { exact: true }).waitFor()
  await map(owner).getByText("in “the old schedule”", { exact: true }).waitFor()
  await button(map(owner), "Clause 1 · Main agreement").click()
  await viewButton(owner, "Write").waitFor()
  await owner.locator(".outline-item[aria-current=location]").getByText("Main agreement", { exact: true }).waitFor()
  await canvas.getByText("These terms prevail over").waitFor()

  await owner.keyboard.press("Control+k")
  await owner.getByRole("searchbox").fill("link map")
  await owner.keyboard.press("Enter")
  assert.deepEqual(await steps(owner), ["Main agreement"])
  const latest = await readContract(pool, scope)
  const edited = structuredClone(latest.draft)
  edited.clauses[days].content = [paragraph(text("See "), link(scopeOfWork), text("."))]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: latest.revision, draft: edited })).status, "saved")
  await map(owner).getByText(`${draft.order.length} clauses · 4 links`, { exact: true }).waitFor()

  await owner.goto(`${workspace}/projects/${scope.projectId}/people`)
  const invitee = { email: "reader@example.test", name: "Synthetic Map Reader", role: "reader", password }
  await registerColleague(owner, reader, invitee)
  await enrolFirstSession(reader, { origin, ...invitee })
  await reader.goto(contract)
  await chooseDocumentView(reader, "Link map")
  await node(reader, "Payment").click()
  await button(next(reader), "Clause 4 · Cross-reference Acceptance").click()
  assert.deepEqual(await steps(reader), ["Payment", "Acceptance"])
  assert(await reader.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth))
  assert(await map(reader).locator(".link-map-canvas").evaluate(element => element.scrollWidth <= element.clientWidth))
  await capture(reader, "map-narrow")
  await button(panel(reader), "Open “Acceptance” in the text").click()
  await viewButton(reader, "Read").waitFor()
  await viewButton(reader).click()
  assert.equal(await viewMenu(reader).getByRole("menuitemradio", { name: "Write", exact: true }).count(), 0)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
