// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { Pool } from "pg"
import { readDraft, removeClause } from "../../src/lib/contract.ts"
import { nameContractSnapshot } from "../../src/server/contract-snapshots.ts"
import { createContract, saveContract } from "../../src/server/contracts.ts"
import { cancelIntegrityRun, enqueueIntegrityRun, listIntegrityRuns, processIntegrityRun, retryIntegrityRun } from "../../src/server/integrity-runs.ts"
import { createProject, setProjectArchived } from "../../src/server/projects.ts"

const owner = "10000000-0000-4000-8000-000000000001"
const reader = "10000000-0000-4000-8000-000000000012"
const outsider = "10000000-0000-4000-8000-000000000011"
const organisationId = "20000000-0000-4000-8000-000000000001"

test("REV-001 database claims, cancellations and results stay attached to an authorised fixed revision", async t => {
  const pool = new Pool({ max: 4, connectionTimeoutMillis: 5000 })
  t.after(() => pool.end())

  const projectId = randomUUID()
  const projectScope = { actorId: owner, organisationId, projectId }
  assert.equal((await createProject(pool, projectScope, projectId, "Isolated queue fixture")).id, projectId)
  const contractId = randomUUID()
  const scope = { ...projectScope, contractId }
  assert.equal((await createContract(pool, scope, "Queue fixture agreement")).id, contractId)
  const incomplete = structuredClone(removeClause(readDraft(null), "definitions"))
  incomplete.clauses.payment.content = [{ type: "paragraph" }]
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft: incomplete })).status, "saved")
  const snapshot = randomUUID()
  assert.equal((await nameContractSnapshot(pool, scope, { id: snapshot, revision: 2, name: "Original terms" })).revision, 2)
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 2, draft: readDraft(null) })).status, "saved")

  const id = randomUUID()
  assert.equal(await enqueueIntegrityRun(pool, scope, snapshot, id, 3), true)
  assert.equal(await enqueueIntegrityRun(pool, scope, snapshot, id, 3), true)
  assert.equal(await enqueueIntegrityRun(pool, scope, snapshot, id, 1), false)
  assert.equal(await enqueueIntegrityRun(pool, { ...scope, actorId: reader }, snapshot, randomUUID(), 1), false)
  assert.deepEqual(await listIntegrityRuns(pool, { ...scope, actorId: outsider }, snapshot), [])
  assert.deepEqual(await listIntegrityRuns(pool, { ...scope, actorId: reader }, snapshot), [])
  assert.equal((await listIntegrityRuns(pool, scope, snapshot))[0].status, "queued")
  assert.equal(await cancelIntegrityRun(pool, { ...scope, actorId: outsider }, snapshot, id), false)

  assert.deepEqual((await Promise.all([processIntegrityRun(pool), processIntegrityRun(pool)])).sort(), [false, true])
  const [finished] = await listIntegrityRuns(pool, scope, snapshot)
  assert.equal(finished.id, id)
  assert.equal(finished.status, "completed")
  assert.equal(finished.revision, 2)
  assert.equal(finished.result.checkedClauses, 5)
  assert.equal(finished.result.starter, "unavailable")
  assert.deepEqual(finished.result.findings.map(finding => finding.kind), ["broken-reference", "empty-clause"])
  assert.equal(await cancelIntegrityRun(pool, scope, snapshot, id), false)

  const cancelled = randomUUID()
  assert.equal(await enqueueIntegrityRun(pool, scope, snapshot, cancelled, 1), true)
  const lease = randomUUID()
  assert.equal((await pool.query("SELECT run_id FROM crossclause.claim_integrity_run($1, 4)", [lease])).rows[0].run_id, cancelled)
  assert.equal(await cancelIntegrityRun(pool, scope, snapshot, cancelled), true)
  assert.equal((await pool.query("SELECT crossclause.finish_integrity_run($1, 'completed', '{}'::jsonb) AS result", [lease])).rows[0].result, false)

  const failed = randomUUID()
  assert.equal(await enqueueIntegrityRun(pool, scope, snapshot, failed, 2), true)
  const failedLease = randomUUID()
  assert.equal((await pool.query("SELECT run_id FROM crossclause.claim_integrity_run($1, 4)", [failedLease])).rows[0].run_id, failed)
  assert.equal((await pool.query("SELECT crossclause.finish_integrity_run($1, 'failed', NULL) AS result", [failedLease])).rows[0].result, true)
  assert.equal(await retryIntegrityRun(pool, { ...scope, actorId: reader }, snapshot, failed, randomUUID()), false)
  assert.equal(await retryIntegrityRun(pool, scope, snapshot, id, randomUUID()), false)
  assert.deepEqual(await Promise.all([
    retryIntegrityRun(pool, scope, snapshot, failed, randomUUID()),
    retryIntegrityRun(pool, scope, snapshot, failed, randomUUID()),
  ]), [true, true])
  assert.equal(await processIntegrityRun(pool), true)
  const attempts = await listIntegrityRuns(pool, scope, snapshot)
  assert.equal(attempts.find(run => run.id === failed).status, "failed")
  const [retry] = attempts.filter(run => run.retryOf === failed)
  assert.equal(attempts.filter(run => run.retryOf === failed).length, 1)
  assert.equal(retry.status, "completed")
  assert.equal(retry.revision, 2)
  assert.equal(retry.checks, 2)
  assert.equal(retry.result.checkedClauses, null)

  const archived = randomUUID()
  assert.equal(await enqueueIntegrityRun(pool, scope, snapshot, archived, 2), true)
  assert.equal(await setProjectArchived(pool, projectScope, 1, true), "saved")
  assert.equal(await enqueueIntegrityRun(pool, scope, snapshot, randomUUID(), 2), false)
  assert.equal(await processIntegrityRun(pool), true)
  const runs = await listIntegrityRuns(pool, scope, snapshot)
  assert.equal(runs.length, 5)
  for (const id of [cancelled, archived]) {
    const run = runs.find(item => item.id === id)
    assert.equal(run.status, "cancelled")
    assert.equal(run.result, null)
  }
})
