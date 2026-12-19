// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { chromium } from "playwright"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { createContract } from "../../../src/server/contracts.ts"
import { requestIntegrityDeletion } from "../../../src/server/integrity-deletion-requests.ts"
import { enqueueIntegrityRun, integrityCheck, processIntegrityRun } from "../../../src/server/integrity-runs.ts"
import { withOrganisationRead, withOrganisationWrite } from "../../../src/server/organisations.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { saveProjectHold } from "../../../src/server/project-holds.ts"
import { saveProjectRetention } from "../../../src/server/project-retention.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"
import { registerColleague } from "../../browser/invite-colleague.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const database = process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL
const pool = new Pool({ connectionString: database })
const fixtureAdminUrl = new URL(database)
assert.equal(fixtureAdminUrl.hostname, "127.0.0.1")
fixtureAdminUrl.username = "postgres"
fixtureAdminUrl.password = "crossclause-synthetic-tests"
const fixtureAdmin = new Pool({ connectionString: fixtureAdminUrl.toString() })
const browser = await chromium.launch()
const agreementName = "Synthetic deletion-review agreement"
const submitName = "Record deletion request"
const confirmName = "I reviewed this check and confirm its deletion request."

try {
  const ownerSession = await browser.newContext()
  const owner = await ownerSession.newPage()
  const stale = await ownerSession.newPage()
  const editor = await browser.newPage()
  for (const page of [owner, editor, stale]) page.setDefaultTimeout(7500)
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const organisation = owner.url()
  const organisationId = new URL(organisation).pathname.split("/")[2]
  const scope = { organisationId, actorId, projectId: randomUUID(), contractId: randomUUID() }
  const project = `${organisation}/projects/${scope.projectId}`
  const review = project + "/settings/check-deletions"
  assert(await createProject(pool, scope, scope.projectId, "Synthetic check retention project"))
  assert(await createContract(pool, scope, agreementName))
  const snapshot = await nameContractSnapshot(pool, scope, { id: randomUUID(), name: "Synthetic fixed check", revision: 1 })
  assert(snapshot)

  const dueRun = randomUUID()
  const secondDue = randomUUID()
  const newer = randomUUID()
  const queued = randomUUID()
  for (const id of [dueRun, secondDue, newer]) {
    assert(await enqueueIntegrityRun(pool, scope, snapshot.id, id, integrityCheck.clauses))
    assert(await processIntegrityRun(pool))
  }
  assert(await enqueueIntegrityRun(pool, scope, snapshot.id, queued, integrityCheck.clauses))
  const aged = await fixtureAdmin.query(`
    UPDATE crossclause.integrity_run SET updated_at = clock_timestamp() - interval '48 hours'
    WHERE (organisation_id, project_id, contract_id) = ($1, $2, $3) AND run_id = ANY($4::uuid[]) AND status = 'completed'
  `, [organisationId, scope.projectId, scope.contractId, [dueRun, secondDue]])
  assert.equal(aged.rowCount, 2)
  const periods = { archiveDays: null, discussionDays: null, checkDays: 1 }
  assert.equal(await saveProjectRetention(pool, scope, { base: 0, requestId: randomUUID(), periods }), "saved")
  const selection = { contractId: scope.contractId, runId: dueRun, policyVersion: 1, holdVersion: 0 }
  for (const runId of [newer, queued]) {
    assert.equal(await requestIntegrityDeletion(pool, scope, { ...selection, runId }, randomUUID()), "unavailable")
  }
  assert.equal(await requestIntegrityDeletion(pool, { ...scope, projectId: randomUUID() }, selection, randomUUID()), "unavailable")

  await owner.goto(project + "/people")
  const invitee = { email: "deletion-request-editor@example.test", name: "Deletion fixture editor", role: "editor", password }
  await registerColleague(owner, editor, invitee)
  await enrolFirstSession(editor, { origin, ...invitee })
  const [access] = await listProjectAccess(pool, scope)
  const editorScope = { ...scope, actorId: access.id }
  assert.equal((await editor.request.get(review)).status(), 404)
  assert.equal(await requestIntegrityDeletion(pool, editorScope, selection, randomUUID()), "unavailable")
  await assert.rejects(withOrganisationWrite(pool, editorScope, client => client.query(`
    INSERT INTO crossclause.integrity_deletion_request
      (organisation_id, project_id, contract_id, run_id, snapshot_id, revision, completed_at, policy_version,
       hold_version, request_id, recorded_by, author_name)
    SELECT organisation_id, project_id, contract_id, run_id, snapshot_id, revision, updated_at, 1, 0,
      $5::uuid, $6::uuid, 'Deletion fixture editor'
    FROM crossclause.integrity_run WHERE (organisation_id, project_id, contract_id, run_id) = ($1, $2, $3, $4)
  `, [organisationId, scope.projectId, scope.contractId, dueRun, randomUUID(), access.id])), { code: "42501" })

  const candidate = (page, id) => page.locator(`[aria-labelledby="check-deletion-${scope.contractId}-${id}"]`)
  await owner.goto(project + "/settings")
  await owner.getByRole("link", { name: "Review checks due for deletion", exact: true }).click()
  await owner.getByRole("heading", { name: "Deletion requests for completed checks", exact: true }).waitFor()
  assert.equal(await owner.getByRole("button", { name: submitName, exact: true }).count(), 2)
  await candidate(owner, dueRun).getByText("Synthetic fixed check · Revision 1", { exact: true }).waitFor()
  await candidate(owner, dueRun).getByText("0 retries reference this run", { exact: true }).waitFor()
  await stale.goto(review)
  const staleRow = candidate(stale, dueRun)
  await staleRow.getByLabel(confirmName, { exact: true }).check()
  assert.equal(await saveProjectHold(pool, scope, {
    base: 0, requestId: randomUUID(), active: true, reason: "Synthetic hold during review",
  }), "saved")
  await staleRow.getByRole("button", { name: submitName, exact: true }).click()
  await staleRow.getByRole("alert").getByText("This check is no longer available for confirmation. Reopen the review.").waitFor()
  await owner.reload()
  await owner.getByText("A preservation hold blocks new deletion requests.", { exact: true }).waitFor()
  assert.equal(await owner.getByRole("button", { name: submitName, exact: true }).count(), 0)
  assert.equal(await saveProjectHold(pool, scope, {
    base: 1, requestId: randomUUID(), active: false, reason: "Synthetic hold released",
  }), "saved")
  assert.equal(await saveProjectRetention(pool, scope, { base: 1, requestId: randomUUID(), periods: { ...periods, checkDays: 3 } }), "saved")
  assert.equal(await saveProjectRetention(pool, scope, { base: 2, requestId: randomUUID(), periods }), "saved")
  assert.equal(await requestIntegrityDeletion(pool, scope, { ...selection, holdVersion: 2 }, randomUUID()), "unavailable")

  await owner.reload()
  const ownerRow = candidate(owner, dueRun)
  await ownerRow.getByLabel(confirmName, { exact: true }).check()
  await ownerRow.getByRole("button", { name: submitName, exact: true }).click()
  await ownerRow.getByRole("status").getByText(/Request recorded by Browser Owner/).waitFor()
  await candidate(owner, secondDue).getByRole("button", { name: submitName, exact: true }).waitFor()

  const readRequests = scope => withOrganisationRead(pool, scope, async client => (await client.query(`
    SELECT request_id AS "requestId", run_id AS "runId", snapshot_id AS "snapshotId", revision,
      policy_version AS "policyVersion", hold_version AS "holdVersion", recorded_by AS "recordedBy", author_name AS author
    FROM crossclause.integrity_deletion_request WHERE project_id = $1
  `, [scope.projectId])).rows)
  const [record, ...otherRecords] = await readRequests(scope)
  await ownerRow.getByText(record.requestId, { exact: true }).waitFor()
  assert.deepEqual(otherRecords, [])
  assert.deepEqual(record, { requestId: record.requestId, runId: dueRun, snapshotId: snapshot.id, revision: 1,
    policyVersion: 3, holdVersion: 2, recordedBy: actorId, author: "Browser Owner" })
  const currentSelection = { ...selection, policyVersion: 3, holdVersion: 2 }
  assert.equal(await requestIntegrityDeletion(pool, scope, currentSelection, record.requestId), "recorded")
  assert.equal(await requestIntegrityDeletion(pool, scope, currentSelection, randomUUID()), "recorded")
  assert.deepEqual(await readRequests(scope), [record])
  assert.deepEqual(await readRequests(editorScope), [])
  assert.deepEqual(await readRequests({ ...scope, organisationId: randomUUID() }), [])
  await assert.rejects(withOrganisationWrite(pool, scope, client => client.query(`
    DELETE FROM crossclause.integrity_deletion_request WHERE request_id = $1
  `, [record.requestId])), { code: "42501" })

  const { rows } = await fixtureAdmin.query(`SELECT status FROM crossclause.integrity_run WHERE run_id = $1`, [dueRun])
  assert.deepEqual(rows, [{ status: "completed" }])
} finally {
  await Promise.all([browser.close(), pool.end(), fixtureAdmin.end()])
}
