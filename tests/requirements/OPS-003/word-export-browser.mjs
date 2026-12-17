// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { createProject } from "../../../src/server/projects.ts"
import { listWordExportEvents, recordWordExport } from "../../../src/server/word-export-events.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const browser = await chromium.launch()
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })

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
  ]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 2, name: "Internal snapshot label" })
  assert(snapshot)
  const endpoint = `${projectUrl}/contracts/${scope.contractId}/versions/${snapshot.id}/print/word`
  assert.equal((await editor.request.head(endpoint)).status(), 200)
  assert.equal((await reader.request.get(endpoint)).status(), 404)
  assert.equal((await owner.request.get(endpoint.replace(snapshot.id, randomUUID()))).status(), 404)
  assert.deepEqual((await listWordExportEvents(pool, scope, null)).events, [])
  assert.equal(await recordWordExport(pool, scope, { id: snapshot.id, revision: 1 }, randomUUID()), false)

  const word = await editor.request.get(endpoint)
  assert.equal(word.status(), 200)
  const requestId = word.headers()["x-request-id"]
  assert.match(requestId, /^[0-9a-f-]{36}$/)
  const people = await listProjectAccess(pool, scope)
  const editorId = people.find(person => person.email === colleague.email).id
  assert.deepEqual((await listWordExportEvents(pool, { ...scope, actorId: editorId }, null)).events, [])
  assert.deepEqual((await listWordExportEvents(pool, other, null)).events, [])
  await assert.rejects(pool.query("UPDATE crossclause.word_export_event SET revision = 1"), { code: "42501" })
  await assert.rejects(pool.query("DELETE FROM crossclause.word_export_event"), { code: "42501" })

  await owner.goto(projectUrl + "/people")
  const history = owner.getByRole("region", { name: "Word export history" })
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

  const revoke = owner.getByRole("button", { name: "Remove access for Audit Editor", exact: true })
  await revoke.click()
  await revoke.waitFor({ state: "hidden" })
  assert.equal((await editor.request.get(endpoint)).status(), 404)
  assert.equal((await listWordExportEvents(pool, scope, null)).events.length, 1)
  await entry.getByText(/^Audit Editor ·.*UTC$/).waitFor()
} finally {
  await Promise.all([browser.close(), pool.end()])
}
