// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import {
  appendRound, listRounds, openRound, readLedger, readLedgerVersions, updateRules,
} from "../../../src/server/negotiation-ledger.ts"
import { createOrganisation, listOrganisations, withOrganisationRead, withOrganisationWrite } from "../../../src/server/organisations.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { issueProjectInvitation, registerProjectInvitee } from "../../../src/server/project-invitations.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"
import { terms, change, advice } from "../NEG-002/advice.mjs"

const fixture = new URL(process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL)
assert.equal(fixture.hostname, "127.0.0.1")
assert.equal(fixture.username, "crossclause_app")
const pool = new Pool({ connectionString: fixture.href })
// Exercise retention only in the disposable fixture.
fixture.username = "postgres"
fixture.password = "crossclause-synthetic-tests"
const admin = new Pool({ connectionString: fixture.href })
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const read = scope => withOrganisationRead(pool, scope, client => readLedger(client, scope))
const list = (scope, before) => withOrganisationRead(pool, scope, client => listRounds(client, scope, before))
const open = (scope, number) => withOrganisationRead(pool, scope, client => openRound(client, scope, number))
const append = (scope, record) => withOrganisationWrite(pool, scope, client => appendRound(client, scope, record))
const update = (scope, input) => withOrganisationWrite(pool, scope, client => updateRules(client, scope, input))
const denied = { status: "denied" }
const conflict = { status: "conflict" }
const saved = number => ({ status: "saved", number })
const rules = [{ kind: "payment", value: "30" }, { kind: "protect", value: "written notice" }]
const point = {
  change, clauseId: "payment", heading: "Payment", original: terms[0], subject: "", position: "counter",
  reason: advice[0].replyReason, counter: advice[0].counter, question: "", concession: "us", agreed: "",
}
const record = (previous, points = [point]) => ({
  id: randomUUID(), revision: 2, sent: 2, policy: 1, previous, label: "Discussion " + (previous + 1), party: "Customer",
  date: "2026-12-02", role: "supplier", points, reply: "Can we agree on 21 days?",
})

async function invite(owner, role) {
  const email = "ledger-" + role + "@example.test"
  const invitation = await issueProjectInvitation(pool, randomUUID(), owner, { id: randomUUID(), role, email })
  assert(await registerProjectInvitee(pool, invitation.token, {
    email, name: "Ledger " + role, password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD,
  }))
  const member = (await listProjectAccess(pool, owner)).find(person => person.email === email)
  return { ...owner, actorId: member.id, grantVersion: member.grantVersion }
}

async function revise(scope, base) {
  const text = base === 1 ? terms[0] : "The client must pay within 30 days."
  const payment = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] }
  const draft = { order: ["payment"], clauses: { payment } }
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base, draft })).revision, base + 1)
}

try {
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const owner = { actorId, organisationId, projectId: randomUUID(), contractId: randomUUID() }
  const otherProject = { ...owner, projectId: randomUUID() }
  const otherOrg = { ...owner, organisationId: randomUUID() }
  assert(await createOrganisation(pool, otherOrg, "Independent company"))
  for (const scope of [owner, otherProject, otherOrg]) {
    assert(await createProject(pool, scope, scope.projectId, "Negotiations"))
    assert(await createContract(pool, scope, "Agreement"))
    await revise(scope, 1)
  }
  const editor = await invite(owner, "editor")
  const reader = await invite(owner, "reader")
  const policy = { id: randomUUID(), policy: 0, rules }
  assert.deepEqual(await read(owner), { latest: 0, policy: 0, owner: true, rules: [], terms: [] })
  assert.deepEqual(await update(editor, policy), denied)
  assert.deepEqual(await update(reader, policy), denied)
  assert.deepEqual(await Promise.all([update(owner, policy), update(owner, policy)]), [saved(1), saved(1)])
  assert.deepEqual(await update(owner, { ...policy, rules: [] }), conflict)
  assert.deepEqual(await update(otherProject, { ...policy, id: randomUUID() }), conflict)
  assert.deepEqual(await read(editor), { latest: 0, policy: 1, owner: false, rules, terms: [] })
  assert.deepEqual((await read(otherProject)).rules, rules)
  assert.deepEqual((await read(otherOrg)).rules, [])
  assert.deepEqual(await list(editor), [])

  const first = record(0)
  assert.deepEqual(await append(reader, first), denied)
  assert.deepEqual(await append(editor, { ...first, policy: 0 }), conflict)
  assert.deepEqual(await append(editor, { ...first, previous: 1 }), conflict)
  assert.deepEqual(await append(editor, { ...first, revision: 1, sent: 1 }), conflict)
  assert.deepEqual(await append(editor, { ...first, points: [{ ...point, original: "a".repeat(4 * 1024 * 1024) }] }),
    { status: "invalid" })
  await assert.rejects(withOrganisationWrite(pool, editor, async client => {
    assert.deepEqual(await appendRound(client, editor, first), saved(1))
    throw Error("Simulated interruption")
  }), /Simulated interruption/)
  assert.equal((await read(owner)).latest, 0)
  assert.deepEqual(await Promise.all([append(editor, first), append(editor, first)]), [saved(1), saved(1)])
  assert.deepEqual(await append(editor, { ...first, reply: "" }), conflict)
  assert.deepEqual(await append(owner, first), conflict)
  assert.deepEqual(await append(editor, { ...first, id: randomUUID() }), conflict)
  const [one] = await list(owner)
  assert.equal(one.author, "Ledger editor")
  assert.equal(one.date, first.date)
  assert.equal(new Date(one.savedAt).toISOString(), one.savedAt)
  assert.equal(one.count, 1)
  assert.equal(one.concessions, 1)
  assert.equal(one.agreements, 0)
  assert.deepEqual(await open(owner, 1), { ...one, points: first.points, reply: first.reply })
  assert.equal(await open(editor, 2), null)
  for (const scope of [reader, { ...otherProject, actorId: editor.actorId }, { ...otherOrg, actorId: editor.actorId }]) {
    assert.equal(await read(scope), null)
    assert.equal(await list(scope), null)
    assert.equal(await open(scope, 1), null)
    assert.deepEqual(await append(scope, first), denied)
  }
  assert.deepEqual(await list(otherProject), [])
  assert.deepEqual(await list(otherOrg), [])

  const termsOf = async () => (await read(editor)).terms.map(({ number, concession, agreed }) => [number, concession, agreed])
  const agreement = { ...point, concession: "both", agreed: point.counter }
  const second = await Promise.all([append(editor, record(1, [agreement])), append(owner, record(1, [agreement]))])
  assert.deepEqual(second.map(item => item.status).sort(), ["conflict", "saved"])
  assert.deepEqual(await termsOf(), [[2, "both", point.counter]])
  assert.deepEqual(await append(editor, record(2)), saved(3))
  assert.deepEqual(await termsOf(), [[3, "us", ""], [2, "none", point.counter]])
  const amended = { ...point, agreed: "Payment in 24 days.", concession: "none" }
  assert.deepEqual(await append(owner, record(3, [amended])), saved(4))
  assert.deepEqual(await termsOf(), [[4, "none", amended.agreed], [3, "us", ""]])
  assert.equal((await read(editor)).terms[1].wording, point.counter)
  const additions = ["Delivery", "Support"].map(subject => ({
    ...point, subject, change: { kind: "add", incoming: subject + " included.", uncertain: false, clause: null },
    clauseId: null, original: "", heading: "", position: "accept", reason: "", counter: "", concession: "them",
  }))
  assert.deepEqual(await append(owner, record(4, additions)), saved(5))
  assert.deepEqual((await read(editor)).terms.slice(0, 2).map(term => term.wording), additions.map(item => item.change.incoming))
  const openDiscussion = { ...point, concession: "none" }
  for (let previous = 5; previous < 21; previous++) {
    assert.deepEqual(await append(editor, record(previous, [openDiscussion])), saved(previous + 1))
  }
  const page = await list(owner)
  assert.equal(page.length, 20)
  assert.equal(page[0].number, 21)
  assert.deepEqual(await list(owner, page.at(-1).number), [one])
  assert.deepEqual((await termsOf()).slice(2), [[4, "none", amended.agreed], [3, "us", ""]])
  assert.deepEqual(await withOrganisationWrite(pool, editor, client => readLedgerVersions(client, editor, true)),
    { latest: 21, policy: 1 })
  assert.equal((await readContract(pool, editor)).revision, 2)
  const updates = await Promise.all([owner, otherProject].map(scope => update(scope, { id: randomUUID(), policy: 1, rules: [] })))
  assert.deepEqual(updates.map(item => item.status).sort(), ["conflict", "saved"])
  assert.deepEqual(await append(owner, record(21)), conflict)
  assert.deepEqual(await update(owner, policy), saved(1))
  assert.equal((await read(owner)).policy, 2)
  await revise(owner, 2)
  assert.deepEqual(await append(owner, { ...record(21), policy: 2 }), conflict)
  assert.deepEqual(await append(editor, first), saved(1))

  // Bypass the adapters with the ordinary application role.
  for (const [scope, rounds, policies] of [[reader, 0, 0], [editor, 21, 2], [otherOrg, 0, 0]]) {
    await withOrganisationRead(pool, scope, async client => {
      assert.equal((await client.query("SELECT FROM crossclause.negotiation_round")).rowCount, rounds)
      assert.equal((await client.query("SELECT FROM crossclause.negotiation_policy")).rowCount, policies)
    })
  }
  await assert.rejects(withOrganisationWrite(pool, editor, client => client.query(`
    INSERT INTO crossclause.negotiation_policy (organisation_id, version, request_id, rules) VALUES ($1, 3, $2, '[]')
  `, [organisationId, randomUUID()])), { code: "42501" })
  for (const query of [
    "UPDATE crossclause.negotiation_round SET reply = ''",
    "DELETE FROM crossclause.negotiation_policy",
    "INSERT INTO crossclause.negotiation_round (actor_name) VALUES ('Fake name')",
  ]) await assert.rejects(withOrganisationWrite(pool, owner, client => client.query(query)), { code: "42501" })

  assert.equal(await setProjectArchived(pool, owner, 1, true), "saved")
  assert.equal(await read(owner), null)
  assert.deepEqual(await append(owner, first), denied)
  assert.equal(await setProjectArchived(pool, owner, 2, false), "saved")
  assert.equal((await read(owner)).latest, 21)
  assert(await revokeProjectAccess(pool, owner, editor.actorId, editor.grantVersion))
  assert.equal(await read(editor), null)
  assert.equal(await open(editor, 1), null)
  assert.deepEqual(await append(editor, first), denied)
  assert.equal((await open(owner, 1)).author, one.author)

  assert.deepEqual(await append(otherProject, { ...first, policy: 2 }), saved(1))
  const purged = await admin.query(`SELECT crossclause.purge_project_data(organisation_id, project_id, created_at) AS done
    FROM crossclause.project WHERE organisation_id = $1 AND project_id = $2`, [organisationId, owner.projectId])
  assert.equal(purged.rows[0].done, true)
  const remaining = await admin.query("SELECT project_id FROM crossclause.negotiation_round WHERE organisation_id = $1", [organisationId])
  assert.deepEqual(remaining.rows, [{ project_id: otherProject.projectId }])
  assert.equal((await read(otherProject)).policy, 2)
} finally {
  await pool.end()
  await admin.end()
}
