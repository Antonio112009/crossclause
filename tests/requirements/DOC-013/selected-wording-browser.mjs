// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { execFileSync } from "node:child_process"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readDraft } from "../../../src/lib/contract.ts"
import { createClauseNote, listContractNotes } from "../../../src/server/contract-notes.ts"
import { createContract, saveContract } from "../../../src/server/contracts.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const browser = await chromium.launch()
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const button = (root, name) => root.getByRole("button", { name, exact: true })
const quote = "Business Day"
const internal = "Ask the customer to confirm its bank's closing time."

try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(7500)
  await enrolFirstSession(page, { origin, email: "owner@example.test", password })
  await page.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await page.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = page.url()
  const scope = {
    organisationId: new URL(workspace).pathname.split("/")[2], actorId, projectId: randomUUID(), contractId: randomUUID(),
  }
  assert(await createProject(pool, scope, scope.projectId, "Project for selected wording"))
  assert(await createContract(pool, scope, "Synthetic selection note"))
  const draft = readDraft(null)
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")
  const href = workspace + "/projects/" + scope.projectId + "/contracts/" + scope.contractId
  await page.goto(href)
  const editor = page.getByTestId("canvas").locator(".tiptap")
  await editor.getByText(/^Business Day means/).waitFor()
  await editor.evaluate((root, length) => root.editor.commands.setTextSelection({ from: 2, to: 2 + length }), quote.length)
  await button(page, "Open commands").click()
  await page.getByRole("dialog", { name: "Commands", exact: true }).getByRole("button", {
    name: "Flag selected wording", exact: true,
  }).click()
  await page.waitForURL(/\/notes\?clause=definitions&revision=2&from=1&to=13$/)
  await page.locator("form").filter({ has: page.getByLabel("Internal note", { exact: true }) })
    .getByText(quote, { exact: true }).waitFor()
  assert.equal((await page.request.get(href + "/notes?clause=definitions&revision=2&from=1&to=80")).status(), 200)
  assert.equal((await page.request.get(href + "/notes?clause=definitions&revision=2&from=1&to=1000000")).status(), 404)

  const replacement = { ...draft, clauses: { ...draft.clauses, definitions: {
    type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Working Day is defined independently." }] }],
  } } }
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 2, draft: replacement })).status, "saved")
  await page.getByLabel("Reason", { exact: true }).selectOption("client")
  await page.getByLabel("Internal note", { exact: true }).fill(internal)
  await button(page, "Add note").click()
  await page.waitForURL(/\/notes\?clause=definitions#note-[a-f0-9-]+$/)
  const [note] = await listContractNotes(pool, scope)
  assert.equal(page.url(), href + "/notes?clause=definitions#note-" + note.id)
  assert.equal(note.revision, 2)
  assert.deepEqual(note.selection, { from: 1, to: 13, quote })
  const thread = page.locator("#note-" + note.id)
  await thread.getByText(quote, { exact: true }).waitFor()
  await thread.getByRole("link", { name: "Original revision 2", exact: true }).click()
  const annotated = href + "?revision=2&clause=definitions&note=" + note.id
  await page.waitForURL(annotated)
  const highlight = page.locator("mark.saved-note-highlight")
  await highlight.getByText(quote, { exact: true }).waitFor()
  assert.equal(await highlight.evaluate(node => getComputedStyle(node).backgroundColor), "rgb(255, 237, 163)")
  const description = page.getByRole("link", { name: "Flagged wording · Check with client", exact: true })
  await description.waitFor()
  assert.equal(await description.getAttribute("href"), new URL(href).pathname + "/notes#note-" + note.id)
  assert.equal(await highlight.getAttribute("aria-describedby"), await description.getAttribute("id"))
  await page.setViewportSize({ width: 360, height: 800 })
  const labelBounds = await description.boundingBox()
  const headingBounds = await page.locator(".paper-metadata").boundingBox()
  assert(labelBounds && headingBounds)
  assert(labelBounds.x >= 0 && labelBounds.x + labelBounds.width <= 360)
  assert(labelBounds.y >= headingBounds.y && labelBounds.y + labelBounds.height <= headingBounds.y + headingBounds.height)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.emulateMedia({ media: "print" })
  assert.equal(await highlight.evaluate(node => getComputedStyle(node).backgroundColor), "rgba(0, 0, 0, 0)")
  await description.waitFor({ state: "hidden" })
  await page.emulateMedia({ media: "screen" })
  const download = page.waitForEvent("download")
  await button(page, "Download DOCX draft").click()
  const document = execFileSync("unzip", ["-p", await (await download).path(), "word/document.xml"], { encoding: "utf8" })
  assert(document.includes(quote))
  for (const metadata of [internal, note.id, note.author, "Check with client", "commentRangeStart"]) {
    assert(!document.includes(metadata))
  }

  const reader = await browser.newPage()
  reader.setDefaultTimeout(7500)
  await page.goto(workspace + "/projects/" + scope.projectId + "/people")
  const invitee = { name: "Synthetic Quote Reader", email: "quote-reader@example.test", role: "reader", password }
  await registerColleague(page, reader, invitee)
  await enrolFirstSession(reader, { origin, ...invitee })
  await reader.goto(annotated)
  await reader.getByText("Revision 2 · Read only", { exact: true }).waitFor()
  await reader.locator("[data-clause=definitions] .clause-body").getByText(/^Business Day means/).waitFor()
  assert.equal(await reader.locator("mark.saved-note-highlight").count(), 0)
  assert.equal(await reader.getByRole("link", { name: "Flagged wording · Check with client", exact: true }).count(), 0)
  assert.equal((await reader.request.get(href + "/notes")).status(), 404)

  assert.equal(await createClauseNote(pool, scope, {
    id: randomUUID(), revision: 2, clause: "definitions", reason: "unresolved", body: internal,
    range: { from: 1, to: 9999 },
  }), null)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
