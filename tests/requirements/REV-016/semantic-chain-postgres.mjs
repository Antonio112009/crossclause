// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { readTestChain, testSourcesCurrent } from "../../../src/server/contract-test-chain.ts"
import { runContractTest } from "../../../src/server/contract-tests.ts"
import { createContract, saveContract } from "../../../src/server/contracts.ts"
import { listOrganisations, withOrganisationRead, withOrganisationWrite } from "../../../src/server/organisations.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { acceptProjectInvitation, issueProjectInvitation, registerProjectInvitee } from "../../../src/server/project-invitations.ts"
import { createProject } from "../../../src/server/projects.ts"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const secret = randomUUID()
async function save(scope, base, terms) {
  const clauses = Object.fromEntries(Object.entries(terms).map(([id, text]) => [id, {
    type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }],
  }]))
  const draft = { order: Object.keys(clauses), clauses }
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base, draft })).revision, base + 1)
}

try {
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  async function agreement(title, terms) {
    const scope = { organisationId, actorId, projectId: randomUUID(), contractId: randomUUID() }
    assert(await createProject(pool, scope, scope.projectId, title))
    assert(await createContract(pool, scope, title))
    await save(scope, 1, terms)
    return scope
  }
  const terms = { payment: "Pay on completion.", services: "Print the artwork within ten days." }
  const main = await agreement("Print terms", terms)
  const annex = await agreement("Materials", { payment: "The customer sends artwork within five days." })
  const confirm = (from, source, to, target, targetRevision = 2) => withOrganisationWrite(pool, from, async client => {
    const { rows: [row] } = await client.query(`
      INSERT INTO crossclause.semantic_link (organisation_id, project_id, contract_id, clause_id, revision,
        target_project_id, target_contract_id, target_clause_id, target_revision, decision)
      VALUES ($1, $2, $3, $4, 2, $5, $6, $7, $8, 'confirmed') RETURNING id
    `, [organisationId, from.projectId, from.contractId, source, to.projectId, to.contractId, target, targetRevision])
    return row.id
  })
  const remove = id => withOrganisationWrite(pool, main, async client => {
    const { rowCount } = await client.query("UPDATE crossclause.semantic_link SET removed_at = clock_timestamp() WHERE id = $1", [id])
    assert.equal(rowCount, 1)
  })
  const run = operation => runContractTest(pool, main, secret, operation)
  const definition = { title: "Production", role: "supplier", clause: "payment", baseline: 2, expectation: "Payment on time.",
    facts: [{ party: "company", text: "We print each item.", kind: "confirmed", source: "" }] }
  const create = async () => {
    const result = await run({ action: "save", revision: 2, definition })
    assert.equal(result.status, "saved")
    const { id, version } = result.test
    return { id, version }
  }
  const test = await create()
  const compare = async (ref = test) => {
    const result = await run({ action: "compare", revision: 2, test: ref })
    assert.equal(result.status, "compared")
    return result.comparison
  }
  const impact = async () => (await run({ action: "impact", revision: 2 })).tests.find(row => row.id === test.id)
  const record = stamp => run({ action: "record", revision: 2, test, stamp })
  const latest = async () => (await run({ action: "history", test })).runs[0].id
  const replay = async id => (await run({ action: "replay", test, id })).snapshot
  const read = (options = {}, scope = main) => withOrganisationRead(pool, scope, client =>
    readTestChain(client, scope, "payment", { revision: 2, ...options }))

  const baseline = await read()
  const current = snapshot => withOrganisationRead(pool, main, client =>
    testSourcesCurrent(client, main, test, baseline.pins, snapshot.pins, false, snapshot.chain))
  await withOrganisationWrite(pool, main, client => client.query(`
    INSERT INTO crossclause.semantic_link (organisation_id, project_id, contract_id, clause_id, revision,
      target_project_id, target_contract_id, target_clause_id, target_revision, decision, dismissal)
    VALUES ($1, $2, $3, 'payment', 2, $4, $5, 'payment', 2, 'rejected', repeat('b', 64))
  `, [organisationId, main.projectId, main.contractId, annex.projectId, annex.contractId]))
  assert.deepEqual(await read(), baseline)
  const legacy = await compare()
  assert.equal((await record(legacy.stamp)).status, "recorded")
  const initial = await latest()
  const first = await confirm(main, "payment", main, "services")
  assert.equal(await current(baseline), false)
  assert.equal((await record(legacy.stamp)).status, "stale")
  const local = await compare()
  assert.deepEqual(local.before, legacy.before)
  assert.equal(local.after.length, 2)
  assert.deepEqual(local.after[0].links, [{ type: "semantic", to: local.after[1].key }])
  assert.deepEqual((await replay(initial)).after, legacy.after)

  const second = await confirm(main, "services", annex, "payment")
  await confirm(annex, "payment", main, "payment")
  const checked = await compare()
  assert.equal(checked.after.length, 3)
  assert.deepEqual(checked.after[2].links, [{ type: "semantic", to: checked.after[0].key }])
  assert.deepEqual((await impact()).reasons, ["wording"])
  assert.equal((await record(checked.stamp)).status, "recorded")
  const saved = await latest()
  const pinned = await create()
  const original = await read()
  assert.equal(await current(original), true)
  assert.deepEqual(original.pins[0].semantic, [first, second].sort())
  assert.deepEqual((await compare(pinned)).before, checked.after)
  assert.deepEqual((await impact()).reasons, [])
  const grant = { enabled: true, provider: "openai", purposes: ["review"], fields: ["question", "document", "deal"],
    maxBytes: 16384, retentionDays: 30, monthlyPence: 1000, runPence: 100 }
  assert(await saveAiPolicy(pool, main, 0, { ...grant, projectIds: [main.projectId] }))
  assert.equal((await read({ model: true })).status, "denied")
  assert(await saveAiPolicy(pool, main, 1, { ...grant, projectIds: [main.projectId, annex.projectId] }))
  assert.equal((await read({ model: true })).status, "ready")
  await save(annex, 2, { payment: "The customer sends artwork within fifteen days." })
  assert.deepEqual((await impact()).reasons, ["wording"])
  assert.match((await compare()).after[2].text, /fifteen/)
  const last = await compare()
  await remove(second)
  assert.equal((await record(last.stamp)).status, "stale")
  assert.deepEqual((await compare(pinned)).before, checked.after)
  assert.deepEqual((await compare()).after, local.after)
  assert.deepEqual((await replay(saved)).after, checked.after)
  await remove(first)
  assert.deepEqual((await compare()).after, legacy.after)
  assert.deepEqual((await replay(saved)).after, checked.after)
  const replacement = await confirm(main, "payment", main, "services")
  assert.deepEqual((await compare()).after, local.after)
  assert.equal((await record(local.stamp)).status, "stale")
  await remove(replacement)

  // The saved root pre-dates all confirmations. Choosing that revision later
  // must not import any of the relationships created after it was written.
  await confirm(main, "payment", annex, "payment", 3)
  await save(main, 2, terms)
  assert.deepEqual((await read({ revision: 3, baseline: 2 })).chain, legacy.before)
  const email = "semantic-reader@example.test"
  const invite = scope => issueProjectInvitation(pool, randomUUID(), scope, { id: randomUUID(), email, role: "editor" })
  assert(await registerProjectInvitee(pool, (await invite(main)).token,
    { email, name: "Editor", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD }))
  const { id } = (await listProjectAccess(pool, main)).find(item => item.email === email)
  const editor = { ...main, actorId: id }
  const snapshot = { revision: 3, pins: original.pins }
  assert.equal((await read(snapshot, editor)).status, "incomplete")
  assert(await acceptProjectInvitation(pool, (await invite(annex)).token, id))
  assert.deepEqual((await read(snapshot, editor)).chain, checked.after)
  const access = (await listProjectAccess(pool, annex)).find(item => item.id === id)
  assert(await revokeProjectAccess(pool, annex, id, access.grantVersion))
  assert.equal((await read(snapshot, editor)).status, "incomplete")
  assert.equal((await read({ revision: 3 }, editor)).chain.length, 1)
} finally {
  await pool.end()
}
