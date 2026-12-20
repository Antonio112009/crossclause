// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { recordClauseRationale } from "../../../src/server/clause-rationale.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listDocumentExportEvents } from "../../../src/server/document-export-events.ts"
import { createProject, readProjectSettings, setProjectArchived } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()

try {
  const owner = await browser.newPage()
  const reviewer = await browser.newPage()
  const guest = await browser.newContext()
  for (const page of [owner, reviewer]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const workspace = owner.url()
  const scope = {
    organisationId: new URL(workspace).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID(),
  }
  assert(await createProject(pool, scope, scope.projectId, "Fictional rationale export project"))
  assert(await createContract(pool, scope, "Fictional rationale export agreement", { id: "sow", version: 1 }))
  const project = workspace + "/projects/" + scope.projectId
  const contract = project + "/contracts/" + scope.contractId
  const initial = await readContract(pool, scope)
  const clause = initial.draft.order[0]
  assert(clause)

  async function saveWording(base, text) {
    const { draft } = await readContract(pool, scope)
    draft.clauses[clause].content = [{ type: "paragraph", content: [{ type: "text", text }] }]
    assert.equal((await saveContract(pool, scope, { base, draft, requestId: randomUUID() })).status, "saved")
  }
  const saved = "The parties retain the inspected deliverables."
  const future = "The draft terms still await further review."
  await saveWording(1, saved)
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), revision: 2, name: "Working terms" })
  assert(snapshot)
  const versions = contract + "/versions"
  const href = versions + "/" + snapshot.id + "/rationale"
  const original = {
    id: randomUUID(), replaces: null, revision: 2, clause, outcome: "change",
    reason: "An earlier reason to replace.", sources: [],
  }
  assert.equal(await recordClauseRationale(pool, scope, original), "saved")
  const reason = "The acceptance meeting settled the wording."
  const source = { reference: "Meeting notes [record](https://example.test/manifest)", note: "<img src=outside> must remain text." }
  assert.equal(await recordClauseRationale(pool, scope, {
    ...original, id: randomUUID(), replaces: original.id, reason, sources: [source],
  }), "saved")
  await saveWording(2, future)
  const futureReason = "A later proposal reopens the discussion."
  assert.equal(await recordClauseRationale(pool, scope, {
    ...original, id: randomUUID(), revision: 3, reason: futureReason,
  }), "saved")

  await owner.goto(versions)
  const download = owner.getByRole("link", { name: "Download rationale report for snapshot Working terms", exact: true })
  assert.equal(new URL(await download.getAttribute("href"), origin).href, href)
  const before = await listDocumentExportEvents(pool, scope, null)
  const headers = await owner.request.head(href)
  assert.equal(headers.status(), 200)
  assert.equal(headers.headers()["cache-control"], "private, no-store")
  assert.equal(headers.headers()["content-type"], "text/markdown; charset=utf-8")
  assert.match(headers.headers()["content-disposition"], /attachment; filename="crossclause-rationale-revision-2\.md"/)
  assert.equal(headers.headers()["x-request-id"], undefined)
  assert.equal((await listDocumentExportEvents(pool, scope, null)).events.length, before.events.length)
  assert.equal((await guest.request.get(href)).status(), 401)
  assert.equal((await owner.request.get(versions + "/" + randomUUID() + "/rationale")).status(), 404)

  const report = await owner.request.get(href)
  assert.equal(report.status(), 200)
  assert.equal(report.headers()["x-content-type-options"], "nosniff")
  const text = await report.text()
  for (const value of ["# Clause rationale report", "Internal review only", "Clause 1", "Clause 2", saved, reason, source.reference.split(" [")[0]]) {
    assert(text.includes(value), "Missing report content: " + value)
  }
  assert(text.includes("\\[record\\]\\(https\\://example.test/manifest\\)"))
  assert(text.includes("\\<img src=outside\\>"))
  for (const value of [future, futureReason, original.reason]) assert(!text.includes(value))
  assert.doesNotMatch(text, /(?<!\\)<img\b/u)
  assert(text.includes(contract + "?revision=2&clause=" + encodeURIComponent(clause)))
  const audits = await listDocumentExportEvents(pool, scope, null)
  assert.equal(audits.events.length, before.events.length + 1)
  const [event] = audits.events
  assert.deepEqual({ actorId: event.actorId, snapshotId: event.snapshotId, revision: event.revision, format: event.format,
    requestId: event.requestId }, { actorId: scope.actorId, snapshotId: snapshot.id, revision: 2, format: "rationale-report",
    requestId: report.headers()["x-request-id"] })

  await owner.goto(project + "/people")
  const colleague = { role: "reviewer", name: "Report reviewer", email: "report-reviewer@example.test", password }
  await registerColleague(owner, reviewer, colleague)
  await enrolFirstSession(reviewer, { origin, ...colleague })
  await reviewer.goto(versions)
  assert.equal(await reviewer.getByRole("link", { name: "Download rationale report for snapshot Working terms", exact: true }).count(), 0)
  assert.equal((await reviewer.request.get(href)).status(), 404)
  assert.equal((await listDocumentExportEvents(pool, scope, null)).events.length, audits.events.length)
  const settings = await readProjectSettings(pool, scope)
  assert.equal(await setProjectArchived(pool, scope, settings.version, true), "saved")
  const archived = await owner.request.get(href)
  assert.equal(archived.status(), 200)
  assert.equal(await archived.text(), text)
} finally {
  await Promise.all([browser.close(), pool.end()])
}
