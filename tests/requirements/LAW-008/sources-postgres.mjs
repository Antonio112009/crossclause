// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { createContract, saveContract } from "../../../src/server/contracts.ts"
import { dealCurrent, readDealBase, readDealVersion, resolveDeal } from "../../../src/server/deal-sources.ts"
import { recordRound, setRedLines } from "../../../src/server/negotiation-history.ts"
import { createOrganisation, listOrganisations, withOrganisationRead, withOrganisationWrite } from "../../../src/server/organisations.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { issueProjectInvitation, registerProjectInvitee } from "../../../src/server/project-invitations.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const base = scope => withOrganisationRead(pool, scope, client => readDealBase(client, scope))
const version = (scope, id, revision) => withOrganisationRead(pool, scope, client => readDealVersion(client, scope, id, revision))
const resolve = (scope, request) => withOrganisationRead(pool, scope, client => resolveDeal(client, scope, request))
const fresh = (scope, request, lock = false) => (lock ? withOrganisationWrite : withOrganisationRead)(pool, scope,
  client => dealCurrent(client, scope, request, lock))

async function revise(scope, base, payment, services) {
  const doc = text => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] })
  const draft = { order: ["payment", "services"], clauses: { payment: doc(payment), services: doc(services) } }
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base, draft })).revision, base + 1)
}

async function invite(owner, role) {
  const email = "deal-" + role + "@example.test"
  const invitation = await issueProjectInvitation(pool, randomUUID(), owner, { id: randomUUID(), role, email })
  assert(await registerProjectInvitee(pool, invitation.token, {
    email, name: "Private editor name", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD,
  }))
  const member = (await listProjectAccess(pool, owner)).find(person => person.email === email)
  return { ...owner, actorId: member.id, grantVersion: member.grantVersion }
}

try {
  const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const owner = { actorId, organisationId, projectId: randomUUID(), contractId: randomUUID() }
  const master = { ...owner, contractId: randomUUID() }
  const outside = { ...owner, projectId: randomUUID(), contractId: randomUUID() }
  const elsewhere = { ...owner, organisationId: randomUUID() }
  assert(await createOrganisation(pool, elsewhere, "Independent company"))
  for (const target of [owner, outside, elsewhere]) {
    assert(await createProject(pool, target, target.projectId, "Private project"))
    assert(await createContract(pool, target, "Private agreement"))
    assert.deepEqual((await base(target)).records, [])
    await revise(target, 1, target === owner ? "Pay within 14 days." : "Out of scope.", "Deliver one report.")
  }
  await revise(owner, 2, "Pay within 10 days.", "Deliver two reports.")
  assert(await createContract(pool, master, "Private master"))
  await revise(master, 1, "Pay within 30 days.", "Unselected master services.")
  const editor = await invite(owner, "editor")
  const reader = await invite(owner, "reader")
  const first = await base(editor)
  assert.equal(first.current.revision, 3)
  assert.deepEqual(first.records.map(r => [r.id, r.head]), [[owner.contractId, 3], [master.contractId, 2]])
  assert.deepEqual(first.terms, [])
  assert.equal((await version(editor, owner.contractId, 2)).clauses[0].text, "Pay within 14 days.")
  assert.equal((await version(editor, master.contractId, 2)).clauses[0].text, "Pay within 30 days.")
  assert.equal((await version(elsewhere, owner.contractId, 1)).head, 2)
  for (const [id, revision] of [[owner.contractId.toUpperCase(), 3], [owner.contractId, 4],
    [outside.contractId, 1], [master.contractId, 0], [master.contractId, 3], ["bad id", 1]]) {
    assert.equal(await version(editor, id, revision), null)
  }
  const policy = { id: randomUUID(), policy: 0, rules: [{ kind: "custom", value: "Confidential funding policy." }] }
  assert.equal((await setRedLines(pool, owner, policy)).status, "saved")
  const agreed = "Allow payment within 21 days."
  const round = async (previous, term) => {
    const point = { change: { clause: "1", kind: "replace", incoming: "Initial request.", uncertain: false },
      position: "counter", subject: "", reason: "Commercial concessions.", question: "",
      counter: "A private counter.", concession: "us", agreed: term }
    const extra = { ...point, change: { clause: null, kind: "add", incoming: "Unmatched.", uncertain: true },
      subject: "Additional terms", agreed: "Unmatched commitment." }
    const result = await recordRound(pool, editor, {
      id: randomUUID(), revision: 3, sent: 2, previous, policy: 1, label: "Private round", party: "Private party",
      date: "2026-11-20", role: "supplier", points: [point, extra], reply: "Private letter.",
    })
    assert.deepEqual(result, { status: "saved", number: previous + 1 })
  }
  await round(0, "Obsolete commitment.")
  await round(1, agreed)
  await round(2, "")
  const latest = await base(editor)
  assert.equal(latest.latest, 3)
  assert.deepEqual(latest.terms, [{ number: 2, clauseId: "payment", clause: "1", heading: "Fees and payment", agreed }])
  const proposal = { kind: "proposal", priority: "unknown", standing: "proposed", text: "Deliver three reports." }
  const message = { kind: "correspondence", priority: "unknown", standing: "unknown", text: "Two reports this month?" }
  const saved = { kind: "record", priority: "source", standing: "agreed", id: master.contractId, revision: 2, head: 2, clause: "1" }
  const term = { kind: "round", priority: "unknown", standing: "agreed", latest: 3, number: 2, clauseId: "payment" }
  const request = { revision: 3, locale: "en-GB", route: "fixture", depth: "auto", sources: [proposal, message, saved, term] }
  const data = await resolve(editor, request)
  assert.deepEqual(data.sources, [
    { source: 1, ...proposal }, { source: 2, ...message },
    { source: 3, kind: "record", standing: "agreed", priority: "source", text: "1. Fees and payment\nPay within 30 days." },
    { source: 4, kind: "round", standing: "agreed", priority: "unknown", text: agreed },
  ])
  assert.deepEqual(data.clauses, [
    { clause: "1", heading: "Fees and payment", text: "Pay within 10 days." },
    { clause: "2", heading: "Scope of services", text: "Deliver two reports." },
  ])
  assert.equal(await fresh(editor, request), true)
  assert.equal(await fresh(editor, request, true), true)
  const prior = { ...saved, id: owner.contractId, head: 3, clause: null }
  const earlier = { ...request, sources: [prior] }
  assert.equal((await resolve(editor, earlier)).sources[0].text,
    "1. Fees and payment\nPay within 14 days.\n\n2. Scope of services\nDeliver one report.")
  for (const source of [{ ...saved, clause: "99" }, { ...saved, head: 1 }, { ...saved, id: outside.contractId },
    { ...prior, revision: 3 }, { ...term, number: 1 }, { ...term, number: 3 }, { ...term, latest: 2 },
    { ...term, clauseId: "services" }]) {
    assert.equal(await resolve(editor, { ...request, sources: [source] }), null)
  }
  for (const target of [reader, { ...editor, contractId: randomUUID() }, { ...elsewhere, actorId: editor.actorId }]) {
    assert.equal(await base(target), null)
    assert.equal(await version(target, master.contractId, 2), null)
    assert.equal(await resolve(target, request), null)
    assert.equal(await fresh(target, request), false)
  }
  process.env.CROSSCLAUSE_NEGOTIATION = "0"
  const hidden = await base(editor)
  assert.equal(hidden.latest, 0)
  assert.deepEqual(hidden.terms, [])
  assert.equal(await resolve(editor, request), null)
  assert.equal(await fresh(editor, request), false)
  assert(await resolve(editor, earlier))
  process.env.CROSSCLAUSE_NEGOTIATION = "1"
  await round(3, "")
  assert.equal(await fresh(editor, request, true), false)
  const updated = { ...request, sources: [saved, { ...term, latest: 4 }] }
  assert(await resolve(editor, updated))
  await revise(master, 2, "Pay within 35 days.", "Other work.")
  assert.equal(await fresh(editor, updated, true), false)
  assert.equal(await resolve(editor, updated), null)
  assert.equal(await fresh(editor, earlier), true)
  await revise(owner, 3, "New payment clause.", "New services.")
  assert.equal(await fresh(editor, earlier), false)
  assert.equal(await resolve(editor, earlier), null)
  assert.equal(await setProjectArchived(pool, owner, 1, true), "saved")
  assert.equal(await base(editor), null)
  assert.equal(await version(editor, master.contractId, 2), null)
  assert.equal(await setProjectArchived(pool, owner, 2, false), "saved")
  assert.equal((await base(editor)).latest, 4)
  assert(await revokeProjectAccess(pool, owner, editor.actorId, editor.grantVersion))
  assert.equal(await base(editor), null)
  assert.equal(await version(editor, owner.contractId, 2), null)
  assert.equal(await fresh(editor, { ...earlier, revision: 4, sources: [proposal] }), false)
} finally {
  await pool.end()
}
