// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { once } from "node:events"
import { createServer } from "node:http"
import { Pool } from "pg"
import { chromium } from "playwright"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()
const button = (parent, name) => parent.getByRole("button", { name, exact: true })
let allowRender = false
let requests = 0

const renderer = createServer(async (request, response) => {
  requests++
  const chunks = []
  for await (const chunk of request) chunks.push(chunk)
  if (!allowRender) {
    response.writeHead(503).end()
    return
  }
  const print = await browser.newPage({ javaScriptEnabled: false })
  try {
    await print.setContent(Buffer.concat(chunks).toString("utf8"))
    const pdf = await print.pdf({ preferCSSPageSize: true, printBackground: true, tagged: true, outline: true })
    response.writeHead(200, { "content-type": "application/pdf", "content-length": pdf.length }).end(pdf)
  } catch {
    response.writeHead(503).end()
  } finally {
    await print.close()
  }
})
renderer.listen(process.env.CROSSCLAUSE_PDF_SOCKET)
await once(renderer, "listening")

try {
  const owner = await browser.newPage({ viewport: { width: 1440, height: 900 }, hasTouch: true })
  const reader = await browser.newPage()
  for (const page of [owner, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const scope = {
    organisationId: new URL(workspace).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID(),
  }
  assert(await createProject(pool, scope, scope.projectId, "Synthetic page navigation project"))
  assert(await createContract(pool, scope, "Synthetic page navigation agreement", { id: "sow", version: 1 }))
  const project = workspace + "/projects/" + scope.projectId
  const contract = project + "/contracts/" + scope.contractId
  const { draft } = await readContract(pool, scope)
  const [first, middle, last] = draft.order
  assert(last)
  draft.order = [first, middle, last]
  draft.clauses = Object.fromEntries(draft.order.map((id, index) => {
    const title = index === 2 ? "Invoice milestones" : "Delivery provisions"
    return [id, { ...draft.clauses[id], attrs: { id, title } }]
  }))
  const wording = "The parties will record the sequence of milestones and confirm the delivery details. "
  draft.clauses[first].content = Array.from({ length: 10 }, () => ({
    type: "paragraph", content: [{ type: "text", text: wording.repeat(10) }],
  }))
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")
  await owner.goto(project + "/people")
  const invitee = { email: "page-reader@example.test", name: "Synthetic page reader", role: "reader", password }
  await registerColleague(owner, reader, invitee)
  await enrolFirstSession(reader, { origin, ...invitee })
  await reader.goto(contract)
  assert.equal(await button(reader, "Pages").count(), 0)
  assert.equal((await reader.request.post(contract + "/preview/pdf?revision=2", { headers: { origin } })).status(), 404)

  await owner.goto(contract + "?clause=" + last)
  const editor = owner.getByTestId("canvas").locator(".tiptap")
  const position = () => editor.evaluate(node => ({ from: node.editor.state.selection.from, to: node.editor.state.selection.to }))
  const initial = await position()
  const rail = owner.getByRole("navigation", { name: "Document pages", exact: true })
  const outline = owner.getByRole("navigation", { name: "Document outline", exact: true })
  const currentPage = () => rail.locator("[aria-current='page']")
  const currentClause = () => outline.locator(".outline-item[aria-current='location']")
  await button(owner, "Pages").click()
  await rail.getByRole("alert").getByText("Page thumbnails are unavailable.", { exact: true }).waitFor()
  assert.equal(requests, 1)
  assert.deepEqual(await position(), initial)

  allowRender = true
  await button(rail, "Retry thumbnails").click()
  await rail.getByText("Saved revision 2", { exact: true }).waitFor()
  await currentPage().locator("canvas[data-rendered='true']").waitFor()
  const originalPage = await currentPage().getAttribute("aria-label")
  assert.match(originalPage, /^Page [2-9]\d*$/)
  assert.equal(requests, 2)

  await currentPage().focus()
  await owner.keyboard.press("Home")
  assert.equal(await button(rail, "Page 1").evaluate(element => element === document.activeElement), true)
  assert.equal(await currentPage().getAttribute("aria-label"), originalPage)
  await owner.keyboard.press("Enter")
  await owner.waitForFunction(() => document.activeElement?.classList.contains("tiptap"))
  assert.equal(await currentPage().getAttribute("aria-label"), "Page 1")
  await button(rail, "Outline").click()
  await currentClause().getByText("Delivery provisions", { exact: true }).waitFor()
  await outline.getByRole("button", { name: /Invoice milestones$/ }).click()
  await button(outline, "Pages").click()
  assert.equal(await currentPage().getAttribute("aria-label"), originalPage)
  assert.equal(requests, 2)

  await button(rail, "Outline").click()
  const move = button(outline, "Move selected clause up")
  await move.click()
  await move.click()
  await currentClause().getByText("Invoice milestones", { exact: true }).waitFor()
  assert.equal(await move.isDisabled(), true)
  await button(outline, "Pages").click()
  await rail.getByText("A newer revision is available.", { exact: true }).waitFor()
  assert.equal(await currentPage().getAttribute("aria-label"), originalPage)
  await button(rail, "Refresh thumbnails").click()
  await currentPage().locator("canvas[data-rendered='true']").waitFor()
  assert.equal(await currentPage().getAttribute("aria-label"), "Page 1")
  assert.equal(requests, 3)
  assert.equal((await readContract(pool, scope)).draft.order[0], last)

  await owner.setViewportSize({ width: 640, height: 900 })
  await rail.waitFor({ state: "hidden" })
  await button(owner, "Toggle outline").tap()
  await rail.waitFor()
  await button(rail, "Page 1").tap()
  await rail.waitFor({ state: "hidden" })
  await owner.waitForFunction(() => document.activeElement?.classList.contains("tiptap"))
} finally {
  await Promise.all([new Promise(resolve => renderer.close(resolve)), browser.close(), pool.end()])
}
