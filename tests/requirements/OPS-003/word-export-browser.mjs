// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { readFile } from "node:fs/promises"
import { createServer } from "node:http"
import { once } from "node:events"
import { Pool } from "pg"
import { chromium } from "playwright"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { withOrganisationRead, withOrganisationWrite } from "../../../src/server/organisations.ts"
import { createProject } from "../../../src/server/projects.ts"
import { listDocumentExportEvents, recordDocumentExport } from "../../../src/server/document-export-events.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const browser = await chromium.launch({ channel: "chromium" })
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const partial = Buffer.from("%PDF-1.7 partial document")
const renderInputs = []
const waitingForRevocation = Promise.withResolvers()
const finishRendering = Promise.withResolvers()
let renderedPdf
let allowRender = false
let waitForRevocation = false
let pendingRevocations = 0
const renderer = createServer(async (request, response) => {
  const chunks = []
  for await (const chunk of request) chunks.push(chunk)
  const html = Buffer.concat(chunks).toString("utf8")
  renderInputs.push(html)
  let pdf = partial
  if (allowRender) {
    try {
      const page = await browser.newPage({ javaScriptEnabled: false })
      try {
        await page.setContent(html)
        pdf = await page.pdf({ preferCSSPageSize: true, printBackground: true })
        renderedPdf = pdf
      } finally {
        await page.close()
      }
    } catch (error) {
      response.writeHead(500).end()
      return
    }
  }
  if (waitForRevocation) {
    if (++pendingRevocations === 2) waitingForRevocation.resolve()
    await finishRendering.promise
  }
  response.writeHead(200, { "content-type": "application/pdf", "content-length": pdf.length }).end(pdf)
})
renderer.listen(process.env.CROSSCLAUSE_PDF_SOCKET)
await once(renderer, "listening")

try {
  const owner = await browser.newPage()
  const editor = await browser.newPage()
  const reader = await browser.newPage()
  for (const page of [owner, editor, reader]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.getByRole("heading", { name: "Browser Fixture Studio", exact: true }).waitFor()
  const organisation = { organisationId: new URL(owner.url()).pathname.split("/")[2], actorId }
  const scope = { ...organisation, projectId: randomUUID(), contractId: randomUUID() }
  const other = { ...organisation, projectId: randomUUID() }
  assert(await createProject(pool, organisation, scope.projectId, "Word audit project"))
  assert(await createProject(pool, organisation, other.projectId, "Another project"))
  const projectUrl = `${owner.url()}/projects/${scope.projectId}`
  await owner.goto(projectUrl + "/people")
  const colleague = { email: "editor@example.test", name: "Audit Editor", role: "editor", password }
  await registerColleague(owner, editor, colleague)
  await enrolFirstSession(editor, { origin, ...colleague })
  const observer = { email: "reader@example.test", name: "Audit Reader", role: "reader", password }
  await registerColleague(owner, reader, observer)
  await enrolFirstSession(reader, { origin, ...observer })

  assert(await createContract(pool, scope, "Synthetic export history draft"))
  const { draft } = await readContract(pool, scope)
  const content = "Confidential synthetic wording in the client copy."
  draft.clauses[draft.order[0]].content = [
    { type: "paragraph", content: [{ type: "text", text: content }] },
    { type: "pageBreak" },
    { type: "paragraph", content: [{ type: "text", text: "This sentence starts on the second page." }] },
  ]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 2, name: "Internal snapshot label" })
  assert(snapshot)
  const print = `${projectUrl}/contracts/${scope.contractId}/versions/${snapshot.id}/print`
  const endpoint = print + "/word"
  const pdfEndpoint = print + "/pdf"
  const current = structuredClone(draft)
  current.clauses[current.order[0]].content[0].content[0].text = "Working revision only."
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 2, draft: current })).status, "saved")
  const pdfHead = await editor.request.head(pdfEndpoint)
  assert.equal(pdfHead.status(), 200)
  assert.equal(pdfHead.headers()["content-type"], "application/pdf")
  assert.equal((await reader.request.get(pdfEndpoint)).status(), 404)
  assert.equal(renderInputs.length, 0)
  assert.equal((await editor.request.head(endpoint)).status(), 200)
  assert.equal((await reader.request.get(endpoint)).status(), 404)
  assert.equal((await owner.request.get(endpoint.replace(snapshot.id, randomUUID()))).status(), 404)
  assert.deepEqual((await listDocumentExportEvents(pool, scope, null)).events, [])
  assert.equal(await recordDocumentExport(pool, scope, { id: snapshot.id, revision: 1 }, randomUUID(), "word"), false)

  const word = await editor.request.get(endpoint)
  assert.equal(word.status(), 200)
  const requestId = word.headers()["x-request-id"]
  assert.match(requestId, /^[0-9a-f-]{36}$/)
  const people = await listProjectAccess(pool, scope)
  const editorId = people.find(person => person.email === colleague.email).id
  assert.deepEqual((await listDocumentExportEvents(pool, { ...scope, actorId: editorId }, null)).events, [])
  assert.deepEqual((await listDocumentExportEvents(pool, other, null)).events, [])
  await assert.rejects(pool.query("UPDATE crossclause.document_export_event SET revision = 1"), { code: "42501" })
  await assert.rejects(pool.query("DELETE FROM crossclause.document_export_event"), { code: "42501" })

  await owner.goto(projectUrl + "/people")
  const history = owner.getByRole("region", { name: "Document export history" })
  const entry = history.getByRole("listitem").filter({ hasText: "Word copy prepared" })
  await entry.getByText(/^Audit Editor ·.*UTC$/).waitFor()
  assert.equal(await entry.getByRole("link", { name: "Revision 2" }).getAttribute("href"),
    `/workspace/${scope.organisationId}/projects/${scope.projectId}/contracts/${scope.contractId}?revision=2`)
  await entry.getByText("Event details", { exact: true }).click()
  for (const value of [editorId, scope.contractId, snapshot.id, requestId]) {
    await entry.getByText(value, { exact: true }).waitFor()
  }
  const entryText = await entry.textContent()
  assert(![content, colleague.email, snapshot.name].some(value => entryText.includes(value)))

  await editor.goto(print)
  await editor.getByRole("button", { name: "Download PDF draft", exact: true }).click()
  await editor.getByRole("alert").getByText(/Could not prepare the PDF/).waitFor()
  assert.equal((await listDocumentExportEvents(pool, scope, null)).events.length, 1)
  await editor.getByRole("button", { name: "Print or save as PDF", exact: true }).waitFor()
  allowRender = true
  const capture = editor.waitForEvent("download")
  await editor.getByRole("button", { name: "Retry PDF download", exact: true }).click()
  const download = await capture
  assert.equal(download.suggestedFilename(), "crossclause-draft-revision-2.pdf")
  assert.deepEqual(await readFile(await download.path()), renderedPdf)
  const source = await (await editor.request.get(print + "/content")).text()
  assert.equal(renderInputs.length, 2)
  assert(renderInputs.every(html => html === source && html.includes(content)))
  assert(!source.includes("Working revision only.") && !source.includes(snapshot.name))
  const [pdfEvent, wordEvent] = (await listDocumentExportEvents(pool, scope, null)).events
  assert.deepEqual([pdfEvent.format, wordEvent.format], ["pdf", "word"])
  assert.deepEqual([pdfEvent.actorId, pdfEvent.snapshotId, pdfEvent.revision], [editorId, snapshot.id, 2])
  await owner.reload()
  await history.getByRole("listitem").filter({ hasText: "PDF copy prepared" }).getByText(/^Audit Editor ·.*UTC$/).waitFor()

  const pageButton = name => editor.getByRole("button", { name, exact: true })
  const flowing = editor.locator('iframe[title="Printable contract"]')
  const pages = editor.locator('iframe[title="Paginated contract"]')
  await editor.evaluate(() => Object.defineProperty(navigator, "pdfViewerEnabled", { value: false, configurable: true }))
  await pageButton("Show PDF pages").click()
  await editor.getByRole("status").getByText(/Your browser cannot display PDF pages here/).waitFor()
  assert(await flowing.isVisible())
  assert.equal(renderInputs.length, 2)
  await editor.reload()
  assert.equal(await editor.evaluate(() => navigator.pdfViewerEnabled), true)
  allowRender = false
  let pageDownloads = 0
  editor.on("download", () => { pageDownloads++ })
  await pageButton("Show PDF pages").click()
  await editor.getByRole("alert").getByText(/Could not prepare the pages/).waitFor()
  assert(await flowing.isVisible())
  assert.equal(await pages.count(), 0)
  assert.equal((await listDocumentExportEvents(pool, scope, null)).events.length, 2)
  allowRender = true
  await pageButton("Retry page view").click()
  await pages.waitFor()
  assert.equal(await flowing.isVisible(), false)
  const pageUrl = await editor.getByRole("link", { name: "Open PDF in a new tab", exact: true }).getAttribute("href")
  assert.match(pageUrl, /^blob:/)
  assert.equal(await pages.getAttribute("src"), `${pageUrl}#toolbar=0`)
  assert.deepEqual(Buffer.from(await editor.evaluate(async url => [...new Uint8Array(await (await fetch(url)).arrayBuffer())], pageUrl)), renderedPdf)
  assert.equal([...renderedPdf.toString("latin1").matchAll(/\/Type\s*\/Page\b/g)].length, 2)
  assert.equal(pageDownloads, 0)
  assert(renderInputs.every(html => html === source))
  assert.deepEqual((await listDocumentExportEvents(pool, scope, null)).events.map(event => [event.format, event.revision]),
    [["pdf", 2], ["pdf", 2], ["word", 2]])
  await pageButton("Back to document preview").click()
  await flowing.waitFor()
  assert.equal(await pages.count(), 0)
  await editor.waitForFunction(url => fetch(url).then(() => false, () => true), pageUrl)

  await editor.goto(origin + "/workspace")
  await editor.getByLabel("Interface language", { exact: true }).selectOption("ru")
  await editor.getByRole("button", { name: "Apply language", exact: true }).click()
  await editor.getByRole("heading", { name: "Организации", exact: true }).waitFor()
  await editor.goto(print)
  const printHeading = editor.getByRole("heading", { name: "Просмотр для печати", exact: true })
  await printHeading.waitFor()
  assert.equal(await printHeading.evaluate(heading => heading.closest("[lang]").lang), "ru")
  await editor.getByRole("button", { name: "Скачать черновик в PDF", exact: true }).waitFor()
  await pageButton("Показать страницы PDF").waitFor()
  await editor.getByRole("link", { name: "Скачать черновик Word", exact: true }).waitFor()
  assert.equal(await (await editor.request.get(print + "/content")).text(), source)

  const draftPdfEndpoint = `${projectUrl}/contracts/${scope.contractId}/preview/pdf?revision=3`
  const draftPreview = await editor.request.post(draftPdfEndpoint, { headers: { origin } })
  assert.equal(draftPreview.status(), 200)
  assert.equal(draftPreview.headers()["content-disposition"], 'inline; filename="crossclause-draft-revision-3.pdf"')
  assert(renderInputs.at(-1).includes("Working revision only."))
  const [draftEvent] = (await listDocumentExportEvents(pool, scope, null)).events
  assert.deepEqual([draftEvent.format, draftEvent.snapshotId, draftEvent.revision, draftEvent.actorId, draftEvent.requestId],
    ["pdf", null, 3, editorId, draftPreview.headers()["x-request-id"]])
  await owner.reload()
  const draftEntry = history.getByRole("listitem").filter({ hasText: "PDF preview prepared" })
  await draftEntry.getByRole("link", { name: "Revision 3" }).waitFor()
  await draftEntry.getByText("Event details", { exact: true }).click()
  assert.equal(await draftEntry.getByText("Snapshot ID", { exact: true }).count(), 0)

  waitForRevocation = true
  const revokedDraft = editor.request.post(draftPdfEndpoint, { headers: { origin } })
  const revokedExport = editor.request.get(pdfEndpoint)
  await waitingForRevocation.promise
  const revoke = owner.getByRole("button", { name: "Remove access for Audit Editor", exact: true })
  await revoke.click()
  await revoke.waitFor({ state: "hidden" })
  finishRendering.resolve()
  assert.equal((await revokedDraft).status(), 404)
  assert.equal((await revokedExport).status(), 404)
  assert.equal((await editor.request.get(endpoint)).status(), 404)
  assert.equal((await editor.request.get(pdfEndpoint)).status(), 404)
  assert.equal((await listDocumentExportEvents(pool, scope, null)).events.length, 4)
  await entry.getByText(/^Audit Editor ·.*UTC$/).waitFor()

  const oldHistory = oldScope => withOrganisationRead(pool, oldScope, async client => {
    const { rows } = await client.query(`
      SELECT request_id FROM crossclause.word_export_event
      WHERE organisation_id = $1 AND project_id = $2 ORDER BY event_id
    `, [scope.organisationId, scope.projectId])
    return rows.map(row => row.request_id)
  })
  assert.deepEqual(await oldHistory(scope), [requestId])
  assert.deepEqual(await oldHistory({ ...scope, actorId: editorId }), [])
  const legacyRequest = randomUUID()
  await withOrganisationWrite(pool, scope, client => client.query(`
    INSERT INTO crossclause.word_export_event (organisation_id, project_id, contract_id, snapshot_id, revision, request_id)
    VALUES ($1, $2, $3, $4, $5, $6)
  `, [scope.organisationId, scope.projectId, scope.contractId, snapshot.id, snapshot.revision, legacyRequest]))
  assert.deepEqual(await oldHistory(scope), [requestId, legacyRequest])
  const [legacy] = (await listDocumentExportEvents(pool, scope, null)).events
  assert.deepEqual([legacy.format, legacy.requestId], ["word", legacyRequest])
} finally {
  finishRendering.resolve()
  await Promise.all([browser.close(), pool.end(), new Promise(resolve => renderer.close(resolve))])
}
