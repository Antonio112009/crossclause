// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listDocumentExportEvents, recordDocumentExport } from "../../../src/server/document-export-events.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const browser = await chromium.launch({ channel: "chromium" })
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })

try {
  const anonymous = await browser.newContext()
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
  assert(await createProject(pool, organisation, scope.projectId, "Report audit project"))
  assert(await createProject(pool, organisation, other.projectId, "Another report project"))
  const projectUrl = owner.url() + "/projects/" + scope.projectId
  await owner.goto(projectUrl + "/people")
  const colleague = { email: "report-editor@example.test", name: "Report Editor", role: "editor", password }
  await registerColleague(owner, editor, colleague)
  await enrolFirstSession(editor, { origin, ...colleague })
  const observer = { email: "report-reader@example.test", name: "Report Reader", role: "reader", password }
  await registerColleague(owner, reader, observer)
  await enrolFirstSession(reader, { origin, ...observer })
  const people = await listProjectAccess(pool, scope)
  const editorId = people.find(person => person.email === colleague.email).id
  const readerId = people.find(person => person.email === observer.email).id

  const title = "Synthetic private contract"
  assert(await createContract(pool, scope, title))
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 1, name: "Private review label" })
  assert(snapshot)
  const { draft } = await readContract(pool, scope)
  const paragraph = { type: "paragraph", content: [{ type: "text", text: "Later revision wording." }] }
  draft.clauses[draft.order[0]].content = [paragraph]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")

  const contractUrl = projectUrl + "/contracts/" + scope.contractId
  const endpoint = contractUrl + "/checks/report?snapshot=" + snapshot.id
  const head = await editor.request.head(endpoint)
  assert.equal(head.status(), 200)
  assert.match(head.headers()["content-type"], /^text\/markdown/)
  assert.equal(head.headers()["x-request-id"], undefined)
  assert.equal((await anonymous.request.get(endpoint)).status(), 401)
  assert.equal((await reader.request.get(endpoint)).status(), 404)
  assert.equal((await editor.request.get(endpoint.replace(snapshot.id, randomUUID()))).status(), 404)
  assert.equal((await editor.request.get(endpoint + "&snapshot=" + snapshot.id)).status(), 404)
  assert.equal(await recordDocumentExport(pool, scope, { id: snapshot.id, revision: 2 }, randomUUID(), "integrity-report"), false)
  assert.equal(await recordDocumentExport(pool, { ...scope, actorId: readerId }, snapshot, randomUUID(), "integrity-report"), false)
  assert.deepEqual((await listDocumentExportEvents(pool, scope, null)).events, [])

  const report = await editor.request.get(endpoint)
  assert.equal(report.status(), 200)
  assert.equal(report.headers()["content-disposition"], 'attachment; filename="crossclause-integrity-revision-1.md"')
  assert.equal(report.headers()["cache-control"], "private, no-store")
  const requestId = report.headers()["x-request-id"]
  assert.match(requestId, /^[0-9a-f-]{36}$/)
  const markdown = await report.text()
  assert.match(markdown, /^# Contract integrity report/)
  assert(markdown.includes(snapshot.name) && markdown.includes("?revision=1"))
  const { events } = await listDocumentExportEvents(pool, scope, null)
  assert.equal(events.length, 1)
  const [event] = events
  assert.deepEqual([event.format, event.contractId, event.snapshotId, event.revision, event.actorId, event.requestId],
    ["integrity-report", scope.contractId, snapshot.id, 1, editorId, requestId])
  assert.deepEqual((await listDocumentExportEvents(pool, { ...scope, actorId: editorId }, null)).events, [])
  assert.deepEqual((await listDocumentExportEvents(pool, other, null)).events, [])

  await owner.goto(projectUrl + "/people")
  const entry = owner.getByRole("region", { name: "Document export history" }).getByRole("listitem")
    .filter({ hasText: "Markdown integrity report prepared" })
  await entry.getByText(/^Report Editor ·.*UTC$/).waitFor()
  assert.equal(await entry.locator("time").getAttribute("datetime"), event.at.toISOString())
  assert.equal(await entry.getByRole("link", { name: "Revision 1" }).getAttribute("href"), new URL(contractUrl).pathname + "?revision=1")
  await entry.getByText("Event details", { exact: true }).click()
  for (const value of [editorId, scope.contractId, snapshot.id, requestId]) {
    await entry.getByText(value, { exact: true }).waitFor()
  }
  const entryText = await entry.textContent()
  assert(![title, snapshot.name, colleague.email].some(value => entryText.includes(value)))

  assert.equal(await setProjectArchived(pool, scope, 1, true), "saved")
  const archived = await editor.request.get(endpoint)
  assert.equal(archived.status(), 200)
  const [archivedEvent, original] = (await listDocumentExportEvents(pool, scope, null)).events
  assert.equal(archivedEvent.requestId, archived.headers()["x-request-id"])
  assert.notEqual(archivedEvent.requestId, requestId)
  assert.equal(archivedEvent.revision, 1)
  assert.equal(original.requestId, requestId)
  assert.equal(await setProjectArchived(pool, scope, 2, false), "saved")
  await owner.reload()
  const revoke = owner.getByRole("button", { name: "Remove access for Report Editor", exact: true })
  await revoke.click()
  await revoke.waitFor({ state: "hidden" })
  assert.equal((await editor.request.get(endpoint)).status(), 404)
  assert.equal((await listDocumentExportEvents(pool, scope, null)).events.length, 2)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
