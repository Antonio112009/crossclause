// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { randomUUID } from "node:crypto"
import { once } from "node:events"
import { createServer } from "node:http"
import { join } from "node:path"
import { chromium } from "playwright"
import { Pool } from "pg"
import { readDraft } from "../../../src/lib/contract.ts"
import { createClauseNote } from "../../../src/server/contract-notes.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { chooseDocumentView, viewButton, viewMenu } from "../../browser/document-view.mjs"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch({ channel: "chromium" })
const button = (parent, name) => parent.getByRole("button", { name, exact: true })
const paragraph = text => ({ type: "paragraph", content: [{ type: "text", text }] })
const sheet = page => page.locator(".paper")
const toggle = page => viewMenu(page).getByRole("menuitemcheckbox", { name: "Dark sheet", exact: true })
const background = locator => locator.evaluate(element => getComputedStyle(element).backgroundColor)
const renderer = createServer(async (request, response) => {
  const chunks = []
  for await (const chunk of request) chunks.push(chunk)
  const sheet = await browser.newPage({ javaScriptEnabled: false })
  try {
    await sheet.setContent(Buffer.concat(chunks).toString("utf8"))
    const pdf = await sheet.pdf({ preferCSSPageSize: true, printBackground: true })
    response.writeHead(200, { "content-type": "application/pdf", "content-length": pdf.length }).end(pdf)
  } catch {
    response.writeHead(503).end()
  } finally { await sheet.close() }
})
renderer.listen(process.env.CROSSCLAUSE_PDF_SOCKET)
await once(renderer, "listening")

async function changeSheet(page, mode, dark) {
  await viewButton(page, mode).press("Enter")
  assert.equal(await toggle(page).getAttribute("aria-checked"), String(!dark))
  await toggle(page).press("Enter")
  await sheet(page).and(page.locator(`[data-sheet-appearance="${dark ? "dark" : "light"}"]`)).waitFor()
}

async function exportsFor(page, contract, text) {
  await button(page, "Preview saved contract").click()
  const dialog = page.getByRole("dialog", { name: "Client preview", exact: true })
  const frame = dialog.frameLocator('iframe[title="Saved client document"]')
  await frame.getByText(text, { exact: true }).waitFor()
  assert.equal(await background(frame.locator("[data-print-document]")), "rgb(255, 255, 255)")
  const [pdfResponse] = await Promise.all([
    page.waitForResponse(response => response.url() === contract + "/preview/pdf?revision=2"),
    button(dialog, "Show PDF pages").click(),
  ])
  assert.equal(pdfResponse.status(), 200)
  const pdf = await pdfResponse.body()
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-")
  await dialog.locator('iframe[title="Paginated contract"]').waitFor()
  await button(dialog, "Close client preview").click()
  await dialog.waitFor({ state: "hidden" })
  const [docx] = await Promise.all([page.waitForEvent("download"), button(page, "Download DOCX draft").click()])
  const file = join(process.env.CROSSCLAUSE_SHEET_TEST_FILES, "client.docx")
  await docx.saveAs(file)
  return {
    pdf: pdf.toString("latin1").replace(/\b(CreationDate|ModDate) \(D:[^)]*\)/g, "$1 (rendered)"),
    word: execFileSync("unzip", ["-p", file, "word/document.xml", "word/styles.xml"], { encoding: "utf8" }),
  }
}

async function readable(locator) {
  return locator.evaluate(element => {
    function luminance(colour) {
      const [red, green, blue] = colour.match(/\d+/g).slice(0, 3).map(Number).map(channel => {
        const value = channel / 255
        return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
      })
      return 0.2126 * red + 0.7152 * green + 0.0722 * blue
    }
    let node = element
    while (getComputedStyle(node).backgroundColor === "rgba(0, 0, 0, 0)") node = node.parentElement
    const values = [getComputedStyle(element).color, getComputedStyle(node).backgroundColor].map(luminance)
    return (Math.max(...values) + 0.05) / (Math.min(...values) + 0.05)
  })
}

try {
  const owner = await browser.newPage({ viewport: { width: 1280, height: 800 } })
  owner.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const scope = { organisationId: new URL(owner.url()).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Sheet appearance fixture"))
  assert(await createContract(pool, scope, "Synthetic dark sheet agreement"))
  const project = owner.url() + "/projects/" + scope.projectId
  const contract = project + "/contracts/" + scope.contractId
  const text = "The parties will agree the review date."
  const draft = structuredClone(readDraft(null))
  draft.clauses.payment.content = [
    paragraph(text),
    { type: "paragraph", content: [{ type: "reference", attrs: { target: "definitions" } }] },
    { type: "table", content: [
      { type: "tableRow", content: [{ type: "tableHeader", content: [paragraph("Evidence status")] }] },
      { type: "tableRow", content: [{ type: "tableCell", content: [paragraph("Awaiting review")] }] },
    ] },
  ]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).revision, 2)
  const note = randomUUID()
  assert(await createClauseNote(pool, scope, { id: note, revision: 2, clause: "payment", reason: "legal",
    body: "Synthetic review note", range: { from: 1, to: 12 } }))
  const payment = sheet(owner).locator('[data-clause="payment"]')
  await owner.goto(contract + "?clause=payment")
  await viewButton(owner, "Write").waitFor()
  const chrome = owner.locator(".topbar")
  const lightChrome = await background(chrome)
  assert.equal(await background(sheet(owner)), "rgb(255, 255, 255)")
  await button(owner, "Pages").click()
  const thumbnail = owner.locator('.draft-page-thumbnail[data-rendered="true"]').first()
  await thumbnail.waitFor()
  const lightThumbnail = await thumbnail.screenshot()
  const lightCopies = await exportsFor(owner, contract, text)
  assert(lightCopies.word.includes(text))
  await changeSheet(owner, "Write", true)
  assert.equal(await background(chrome), lightChrome)
  assert.notEqual(await background(sheet(owner)), "rgb(255, 255, 255)")
  for (const locator of [payment.getByText(text, { exact: true }), payment.locator("h3 span").first(),
    payment.locator(".inline-reference"), payment.getByRole("columnheader"), payment.getByRole("cell")]) {
    assert(await readable(locator) >= 4.5, "Dark sheet text should meet the required contrast")
  }
  assert.notEqual(await background(payment.getByRole("columnheader")), await background(sheet(owner)))
  assert.deepEqual(await thumbnail.screenshot(), lightThumbnail)
  assert.deepEqual(await exportsFor(owner, contract, text), lightCopies)
  await owner.emulateMedia({ media: "print" })
  assert.equal(await background(sheet(owner)), "rgb(255, 255, 255)")
  await owner.emulateMedia({ media: "screen" })

  await chooseDocumentView(owner, "Read", "keyboard")
  await button(owner, "Dark appearance").click()
  await owner.locator('.workspace[data-appearance="dark"]').waitFor()
  assert.notEqual(await background(chrome), lightChrome)
  await viewButton(owner, "Read").click()
  assert.equal(await toggle(owner).getAttribute("aria-checked"), "true")
  await owner.keyboard.press("Escape")
  await chooseDocumentView(owner, "Structure")
  await viewButton(owner, "Structure").click()
  assert(await toggle(owner).isDisabled())
  await owner.keyboard.press("Escape")
  await owner.goto(contract + `?revision=2&clause=payment&note=${note}`)
  await viewButton(owner, "Read").waitFor()
  const highlight = payment.locator(".saved-note-highlight")
  await highlight.waitFor()
  assert(await readable(highlight) >= 4.5, "Review highlighting should meet the required contrast")
  assert.notEqual(await background(highlight), await background(sheet(owner)))
  await changeSheet(owner, "Read", false)
  assert(await readable(highlight) >= 4.5, "Light sheet review highlighting should remain readable")
  await changeSheet(owner, "Read", true)

  const savedPreferences = await owner.context().storageState()
  const readerContext = await browser.newContext({ storageState: { cookies: [], origins: savedPreferences.origins } })
  const reader = await readerContext.newPage()
  reader.setDefaultTimeout(7500)
  await owner.goto(project + "/people")
  const invitee = { email: "sheet-reader@example.test", name: "Sheet Reader", role: "reader", password }
  await registerColleague(owner, reader, invitee)
  await enrolFirstSession(reader, { origin, ...invitee })
  await reader.goto(contract)
  await viewButton(reader, "Read").waitFor()
  assert.equal(await background(sheet(reader)), "rgb(255, 255, 255)")
  await changeSheet(reader, "Read", true)
  await reader.reload()
  await sheet(reader).and(reader.locator('[data-sheet-appearance="dark"]')).waitFor()

  await owner.addInitScript(() => {
    const store = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key.endsWith(":sheet")) throw new DOMException("Synthetic unavailable storage", "SecurityError")
      return store.call(this, key, value)
    }
  })
  await owner.goto(contract)
  await sheet(owner).and(owner.locator('[data-sheet-appearance="dark"]')).waitFor()
  await changeSheet(owner, "Write", false)
  await owner.reload()
  await sheet(owner).and(owner.locator('[data-sheet-appearance="dark"]')).waitFor()
  assert.equal((await readContract(pool, scope)).revision, 2)
} finally {
  await Promise.all([new Promise(resolve => renderer.close(resolve)), browser.close(), pool.end()])
}
