// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { once } from "node:events"
import { createServer } from "node:http"
import { chromium } from "playwright"
import { Pool } from "pg"
import { createClauseNote } from "../../../src/server/contract-notes.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch({ channel: "chromium" })
const renderedInputs = []
let allowRender = false
let renderedPdf
const renderer = createServer(async (request, response) => {
  const chunks = []
  for await (const chunk of request) chunks.push(chunk)
  const html = Buffer.concat(chunks).toString("utf8")
  renderedInputs.push(html)
  if (!allowRender) {
    response.writeHead(503).end()
    return
  }
  const page = await browser.newPage({ javaScriptEnabled: false })
  try {
    await page.setContent(html)
    renderedPdf = await page.pdf({ preferCSSPageSize: true, printBackground: true })
    response.writeHead(200, { "content-type": "application/pdf", "content-length": renderedPdf.length }).end(renderedPdf)
  } catch {
    response.writeHead(503).end()
  } finally {
    await page.close()
  }
})
renderer.listen(process.env.CROSSCLAUSE_PDF_SOCKET)
await once(renderer, "listening")
const button = (parent, name) => parent.getByRole("button", { name, exact: true })

try {
  const owner = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  owner.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.getByLabel("Project name").fill("Client preview project")
  await button(owner, "Create project").click()
  await owner.getByRole("heading", { name: "Client preview project", exact: true }).waitFor()
  const project = owner.url()
  const [, , organisationId, , projectId] = new URL(project).pathname.split("/")
  const scope = { organisationId, projectId, contractId: randomUUID(), actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID }
  assert(await createContract(pool, scope, "Synthetic preview agreement", { id: "sow", version: 1 }))
  const { draft } = await readContract(pool, scope)
  const [first, , , , selected, last] = draft.order
  const text = "The review period begins on receipt."
  const footnote = "Send a dated receipt to both parties."
  const note = "Private note about agreeing a time limit."
  const paragraph = { type: "paragraph", content: [{ type: "text", text: `${text} `.repeat(45) }] }
  draft.clauses[first].content = Array.from({ length: 4 }, () => paragraph)
  draft.clauses[selected].content = [{ type: "paragraph", content: [
    { type: "text", text }, { type: "reference", attrs: { target: last } }, { type: "footnote", attrs: { text: footnote } },
  ] }]
  draft.clauses[last].content = Array.from({ length: 4 }, () => paragraph)
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")
  assert(await createClauseNote(pool, scope, { id: randomUUID(), revision: 2, clause: selected, reason: "note", body: note }))
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 2, name: "Frozen client preview" })
  assert(snapshot)
  const contract = `${project}/contracts/${scope.contractId}`
  const previewHref = contract + "/preview?revision=2"
  const pdfHref = contract + "/preview/pdf?revision=2"
  assert.equal((await owner.request.post(pdfHref, { headers: { origin: "https://different.example.test" } })).status(), 404)
  assert.equal(renderedInputs.length, 0)
  const [editablePreview, fixedPreview] = await Promise.all([
    owner.request.get(previewHref), owner.request.get(`${contract}/versions/${snapshot.id}/print/content`),
  ])
  assert.equal(editablePreview.status(), 200)
  assert.equal(editablePreview.headers()["cache-control"], "private, no-store")
  const previewHtml = await editablePreview.text()
  assert.equal(previewHtml, await fixedPreview.text())
  assert(!previewHtml.includes(note))

  await owner.goto(contract)
  const outline = owner.getByRole("navigation", { name: "Document outline", exact: true })
  const active = outline.getByRole("button", { name: /Acceptance$/ })
  await active.click()
  const canvas = owner.getByTestId("canvas")
  const originalScroll = await canvas.evaluate(element => element.scrollTop)
  const open = button(owner, "Preview saved contract")
  const modal = owner.getByRole("dialog", { name: "Client preview" })
  const document = modal.frameLocator('iframe[title="Saved client document"]')
  await open.click()
  await modal.getByText("Saved revision 2", { exact: true }).waitFor()
  await document.getByRole("heading", { name: /Acceptance$/ }).waitFor()
  await document.getByText(footnote, { exact: true }).waitFor()
  await modal.getByText("Plain layout · A4", { exact: true }).waitFor()
  assert.equal(await document.getByText("Plain layout · A4", { exact: true }).count(), 0)
  const wordPagination = "Word uses Georgia. Page breaks may change if this font is unavailable."
  await modal.getByText(wordPagination, { exact: true }).waitFor()
  assert.equal(await document.getByText(wordPagination, { exact: true }).count(), 0)
  assert.equal(await document.getByText(note, { exact: true }).count(), 0)
  assert.equal(await document.getByRole("link", { name: "Clause " + (draft.order.indexOf(last) + 1), exact: true }).getAttribute("href"), "#clause-" + last)
  await owner.waitForFunction(() => document.querySelector('iframe[title="Saved client document"]')?.contentDocument?.scrollingElement?.scrollTop > 0)
  const frame = modal.locator('iframe[title="Saved client document"]')
  const pages = modal.locator('iframe[title="Paginated contract"]')
  assert.equal(await owner.evaluate(() => navigator.pdfViewerEnabled), true)
  await button(modal, "Show PDF pages").click()
  await modal.getByRole("alert").getByText(/Could not prepare the pages/).waitFor()
  assert(await frame.isVisible())
  assert.equal(await pages.count(), 0)
  assert.deepEqual(renderedInputs, [previewHtml])

  allowRender = true
  await button(modal, "Retry page view").click()
  await pages.waitFor()
  assert.equal(await frame.isVisible(), false)
  const firstPdf = new URL(await pages.getAttribute("src"))
  firstPdf.hash = ""
  assert.equal(firstPdf.protocol, "blob:")
  const bytes = await owner.evaluate(async url => [...new Uint8Array(await (await fetch(url)).arrayBuffer())], firstPdf.href)
  assert.deepEqual(Buffer.from(bytes), renderedPdf)
  assert([...renderedPdf.toString("latin1").matchAll(/\/Type\s*\/Page\b/g)].length > 1)
  await button(modal, "Back to document preview").click()
  await frame.waitFor()
  await owner.waitForFunction(url => fetch(url).then(() => false, () => true), firstPdf.href)
  await owner.waitForFunction(() => document.querySelector('iframe[title="Saved client document"]')?.contentDocument?.scrollingElement?.scrollTop > 0)

  await frame.evaluate(element => {
    element.contentWindow.print = () => { element.dataset.printed = element.contentDocument.title }
  })
  await button(modal, "Print or save as PDF").click()
  assert.equal(await frame.getAttribute("data-printed"), "Synthetic preview agreement")
  await button(modal, "Close client preview").click()
  await modal.waitFor({ state: "hidden" })
  assert(await open.evaluate(element => document.activeElement === element))
  assert.equal(await canvas.evaluate(element => element.scrollTop), originalScroll)
  assert.equal(await active.getAttribute("aria-current"), "location")

  await open.click()
  const newTab = modal.getByRole("link", { name: "Open in a new tab", exact: true })
  const [detached] = await Promise.all([
    owner.context().waitForEvent("page"),
    newTab.click(),
  ])
  await detached.waitForURL(previewHref + "#clause-" + selected)
  await detached.getByRole("heading", { name: /Acceptance$/ }).waitFor()
  assert.equal(await detached.evaluate(() => window.opener), null)
  assert.equal(await detached.getByText(note, { exact: true }).count(), 0)
  await modal.waitFor({ state: "hidden" })
  assert(await open.evaluate(element => document.activeElement === element))
  assert.equal(await canvas.evaluate(element => element.scrollTop), originalScroll)

  await open.click()
  const updated = "The new version allows five working days."
  draft.clauses[selected].content[0].content[0].text = updated
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 2, draft })).status, "saved")
  await modal.getByText("A newer saved revision is available.", { exact: true }).waitFor()
  await modal.getByText("Saved revision 2", { exact: true }).waitFor()
  assert.equal(await document.getByText(updated, { exact: false }).count(), 0)
  assert.equal(await newTab.getAttribute("href"), new URL(previewHref).pathname + "?revision=2#clause-" + selected)
  await detached.reload()
  await detached.getByText(footnote, { exact: true }).waitFor()
  assert.equal(await detached.getByText(updated, { exact: false }).count(), 0)
  await detached.close()
  const nextHref = contract + "/preview?revision=3"
  await button(modal, "Show PDF pages").click()
  await pages.waitFor()
  const stalePdf = new URL(await pages.getAttribute("src"))
  stalePdf.hash = ""
  assert.equal(renderedInputs.at(-1), previewHtml)
  assert(!renderedInputs.at(-1).includes(updated))
  await owner.route(nextHref, route => route.fulfill({ status: 503, body: "Unavailable" }))
  await button(modal, "Refresh preview").click()
  await owner.waitForFunction(url => fetch(url).then(() => false, () => true), stalePdf.href)
  await modal.getByRole("alert").filter({ hasText: "Could not load the saved preview." }).waitFor()
  assert.equal(await modal.locator("iframe").isVisible(), false)
  assert(await button(modal, "Print or save as PDF").isDisabled())
  assert.equal(await newTab.count(), 0)
  assert.equal(await modal.getByText(wordPagination, { exact: true }).count(), 0)
  await owner.unroute(nextHref)
  await button(modal, "Refresh preview").click()
  await document.getByText(updated, { exact: false }).waitFor()
  await modal.getByText("Saved revision 3", { exact: true }).waitFor()
  await button(modal, "Show PDF pages").click()
  await pages.waitFor()
  assert(renderedInputs.at(-1).includes(updated))
  assert(!renderedInputs.at(-1).includes(note))
  const latestPdf = new URL(await pages.getAttribute("src"))
  latestPdf.hash = ""
  await owner.keyboard.press("Escape")
  await owner.waitForFunction(url => fetch(url).then(() => false, () => true), latestPdf.href)
  await modal.waitFor({ state: "hidden" })

  await owner.goto(project + "/people")
  const reader = await browser.newPage()
  const colleague = { email: "reader@example.test", name: "Preview reader", role: "reader", password }
  await registerColleague(owner, reader, colleague)
  await enrolFirstSession(reader, { origin, ...colleague })
  await reader.goto(contract)
  await reader.getByRole("heading", { name: "Synthetic preview agreement", level: 1, exact: true }).waitFor()
  assert.equal(await button(reader, "Preview saved contract").count(), 0)
  assert.equal((await reader.request.get(previewHref)).status(), 404)
  assert.equal((await reader.request.post(pdfHref, { headers: { origin } })).status(), 404)
  assert.equal(renderedInputs.length, 4)
} finally {
  await Promise.all([browser.close(), pool.end(), new Promise(resolve => renderer.close(resolve))])
}
