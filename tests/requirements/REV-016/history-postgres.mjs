// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { readTestChain } from "../../../src/server/contract-test-chain.ts"
import {
  appendTestRun, clearTestHistory, latestTestRuns, listTestRuns, readRunPins,
} from "../../../src/server/contract-test-history.ts"
import { deleteContractTest, saveContractTest } from "../../../src/server/contract-test-store.ts"
import { createContract, saveContract } from "../../../src/server/contracts.ts"
import { listOrganisations, withOrganisationRead, withOrganisationWrite } from "../../../src/server/organisations.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { acceptProjectInvitation, issueProjectInvitation, registerProjectInvitee } from "../../../src/server/project-invitations.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"

const fixture = new URL(process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL)
assert.equal(fixture.hostname, "127.0.0.1")
assert.equal(fixture.username, "crossclause_app")
const pool = new Pool({ connectionString: fixture.href })
fixture.username = "postgres"
fixture.password = "crossclause-synthetic-tests"
const admin = new Pool({ connectionString: fixture.href })
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const list = (scope, test) => withOrganisationRead(pool, scope, client => listTestRuns(client, scope, test))
const latest = scope => withOrganisationRead(pool, scope, client => latestTestRuns(client, scope))
const load = (scope, test, id) => withOrganisationRead(pool, scope, client => readRunPins(client, scope, test, id))
const clear = (scope, test) => withOrganisationWrite(pool, scope, client => clearTestHistory(client, scope, test))
const append = (scope, test, row) => withOrganisationWrite(pool, scope, client => appendTestRun(client, scope, test, row))
const terms = text => ({ order: ["payment"], clauses: { payment: {
  type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }],
} } })

try {
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  async function create(title) {
    const scope = { actorId, organisationId, projectId: randomUUID(), contractId: randomUUID() }
    assert(await createProject(pool, scope, scope.projectId, title))
    assert(await createContract(pool, scope, title))
    assert.equal((await saveContract(pool, scope, { base: 1, requestId: randomUUID(), draft: terms("Pay on delivery.") })).revision, 2)
    return scope
  }
  const agreement = await create("Agreement")
  const linked = await create("Payment schedule")
  const email = "author@example.test"
  const invite = scope => issueProjectInvitation(pool, randomUUID(), scope, { id: randomUUID(), email, role: "editor" })
  assert(await registerProjectInvitee(pool, (await invite(agreement)).token, {
    name: "Author", email, password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD,
  }))
  const { id } = (await listProjectAccess(pool, agreement)).find(member => member.email === email)
  assert(await acceptProjectInvitation(pool, (await invite(linked)).token, id))
  const editor = { ...agreement, actorId: id }
  const select = (scope, revision) => withOrganisationRead(pool, scope, client =>
    readTestChain(client, scope, "payment", { revision }))
  const { pins: before, chain } = await select(agreement, 2)
  const schedule = await select(linked, 2)
  const definition = { title: "Timing", role: "supplier", clause: "payment", baseline: 2, expectation: "Prompt payment.",
    facts: [{ party: "company", text: "We pay contractors weekly.", kind: "confirmed", source: "Internal note" }] }
  const save = (data, test) => withOrganisationWrite(pool, editor, client => saveContractTest(client, editor, data, before, test))
  const { test } = await save(definition)
  const first = { definition, before, after: before, chain, fingerprint: "a".repeat(64) }
  assert.deepEqual(await list(editor, test), [])
  assert(await append(editor, test, first))
  assert(!await append(editor, test, { ...first, definition: { ...definition, title: "Changed" } }))
  assert(!await append(editor, test, { ...first, after: [{ ...before[0], requestId: randomUUID() }] }))
  const { key, href, number, contract, revision } = schedule.chain[0]
  const evaluation = {
    assessment: { summary: "Payment is due on delivery.", conditional: false, findings: [{
      change: "unchanged", reason: "Same deadline.", company: "Earlier collection.", counterparty: "Payment at delivery.",
      next: "Verify evidence of delivery.", evidence: [{ side: "after", key, quote: "Pay on delivery." }],
    }] },
    model: "synthetic", pence: 3, citations: [{ key, href, number, contract, revision, side: "after" }],
  }
  const ai = { definition, before, after: [...before, ...schedule.pins], chain: [...chain, ...schedule.chain],
    fingerprint: "b".repeat(64), evaluation }
  assert(!await append(editor, test, ai))
  assert(await saveAiPolicy(pool, agreement, 0, { enabled: true, provider: "openai", purposes: ["review"],
    fields: ["question", "document", "deal"], projectIds: [agreement.projectId, linked.projectId],
    maxBytes: 16384, retentionDays: 30, monthlyPence: 1000, runPence: 100 }))
  assert(await append(editor, test, ai))
  const [report, local] = await list(editor, test)
  assert.deepEqual(report.evaluation, evaluation)
  assert.equal(local.evaluation, undefined)
  assert.deepEqual(await load(editor, test, report.id), { definition, before, after: ai.after })
  assert.deepEqual((await latest(editor)).get(test.id), { date: report.date, fingerprint: ai.fingerprint, ai: true,
    revision: 2, version: 1, lastAi: { fingerprint: ai.fingerprint, version: 1 } })
  assert.equal(await list(agreement, test), null)
  assert.equal(await load(agreement, test, report.id), null)
  assert(!await clear(agreement, test))
  assert(!await append(agreement, test, first))
  assert.equal((await latest(agreement)).size, 0)

  assert.equal(await setProjectArchived(pool, linked, 1, true), "saved")
  assert.equal(await load(editor, test, report.id), null)
  assert.deepEqual(await list(editor, test), [local])
  assert.equal((await latest(editor)).get(test.id).fingerprint, "")
  assert.equal(await setProjectArchived(pool, linked, 2, false), "saved")
  assert.deepEqual(await list(editor, test), [report, local])

  assert.equal((await saveContract(pool, agreement, { base: 2, requestId: randomUUID(), draft: terms("Pay weekly.") })).revision, 3)
  assert(!await append(editor, test, first))
  const { test: next } = await save({ ...definition, facts: [{ ...definition.facts[0], text: "We pay monthly." }] }, test)
  assert.equal(await list(editor, test), null)
  assert(!await clear(editor, test))
  assert.deepEqual(await list(editor, next), [report, local])
  const revised = { ...first, definition: next.definition, after: (await select(agreement, 3)).pins }
  assert(await append(editor, next, revised))
  const summary = (await latest(editor)).get(test.id)
  assert.equal(summary.version, 2)
  assert.equal(summary.revision, 3)
  assert.equal(summary.ai, false)
  assert.deepEqual(summary.lastAi, { fingerprint: ai.fingerprint, version: 1 })

  const { test: other } = await save(definition)
  assert(await append(editor, other, { ...ai, after: [...revised.after, ...schedule.pins] }))
  const grant = (await listProjectAccess(pool, linked)).find(member => member.id === id)
  assert(await revokeProjectAccess(pool, linked, id, grant.grantVersion))
  assert.equal(await load(editor, next, report.id), null)
  assert.equal((await latest(editor)).get(test.id).lastAi.fingerprint, "")
  assert.equal((await withOrganisationRead(pool, editor, client =>
    client.query("SELECT FROM crossclause.contract_test_run WHERE evaluation IS NOT NULL"))).rowCount, 0)
  assert(await clear(editor, other))
  const count = async () => (await admin.query("SELECT FROM crossclause.contract_test_run_slot")).rowCount
  assert.equal(await count(), 3)
  const purged = await admin.query(`SELECT crossclause.purge_project_data(organisation_id, project_id, created_at) AS done
    FROM crossclause.project WHERE organisation_id = $1 AND project_id = $2`, [organisationId, linked.projectId])
  assert.equal(purged.rows[0].done, true)
  assert.equal(await count(), 2)
  assert.equal((await latest(editor)).get(test.id).lastAi, undefined)
  assert((await Promise.all(Array.from({ length: 21 }, () => append(editor, next, revised)))).every(Boolean))
  assert.equal((await list(editor, next)).length, 20)
  assert.equal(await count(), 20)
  assert.equal(await load(editor, next, local.id), null)
  assert.deepEqual(await withOrganisationWrite(pool, editor, client => deleteContractTest(client, editor, next)),
    { status: "deleted" })
  assert.equal(await count(), 0)
  assert.equal((await admin.query("SELECT FROM crossclause.contract_test_run")).rowCount, 0)
} finally {
  await Promise.all([pool.end(), admin.end()])
}
