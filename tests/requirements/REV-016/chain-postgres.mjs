// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { referenceVariable } from "../../../src/lib/contract-references.ts"
import { passageChange } from "../../../src/lib/contract-tests.ts"
import { saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { linkContractClause } from "../../../src/server/contract-references.ts"
import { readTestChain, testSourcesCurrent } from "../../../src/server/contract-test-chain.ts"
import { parseTestAssessment } from "../../../src/server/contract-test-evidence.ts"
import { saveContractTest } from "../../../src/server/contract-test-store.ts"
import { createContract, saveContract } from "../../../src/server/contracts.ts"
import { listOrganisations, withOrganisationRead, withOrganisationWrite } from "../../../src/server/organisations.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { acceptProjectInvitation, issueProjectInvitation, registerProjectInvitee } from "../../../src/server/project-invitations.ts"
import { createProject } from "../../../src/server/projects.ts"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const text = value => ({ type: "text", text: value })
const reference = id => ({ type: "textVariable", attrs: referenceVariable(id, "linked schedule") })
const internal = (target, relationship) => ({ type: "reference", attrs: { target, relationship } })
const save = async (scope, base, passages) => {
  const clauses = Object.fromEntries(Object.entries(passages).map(([id, content]) =>
    [id, { type: "doc", attrs: { title: "Term" }, content: [{ type: "paragraph", content }] }]))
  const draft = { order: Object.keys(clauses), clauses }
  assert.equal((await saveContract(pool, scope, { base, requestId: randomUUID(), draft })).revision, base + 1)
}

try {
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const agreements = []
  for (const title of ["Agreement", "Schedule", "Exceptions"]) {
    const scope = { organisationId, actorId, projectId: randomUUID(), contractId: randomUUID() }
    assert(await createProject(pool, scope, scope.projectId, title))
    assert(await createContract(pool, scope, title))
    agreements.push(scope)
  }
  const [agreement, schedule, exceptions] = agreements
  const [first, second, back] = agreements.map(() => randomUUID())
  const exception = words => ({ payment: [text(words), reference(back)] })
  await save(exceptions, 1, exception("Full reimbursement under the "))
  await save(schedule, 1, { payment: [text("Except as set out in the "), reference(second)] })
  const root = {
    payment: [text("Pay within five "), internal("business-day"), text(" except under "),
      internal("acceptance", "exception"), text(" and the "), reference(first)],
    definitions: [text("Weekdays excluding holidays.")],
    acceptance: [text("Inspection must precede payment.")],
    services: [text("Unrelated confidential service details.")],
  }
  await save(agreement, 1, root)
  for (const [source, id, target] of [[agreement, first, schedule], [schedule, second, exceptions], [exceptions, back, agreement]]) {
    assert(await linkContractClause(pool, source, { id, projectId: target.projectId, contractId: target.contractId,
      clause: "payment", revision: 2, relationship: "obligation", wording: "linked schedule" }))
  }
  const load = (options = {}, scope = agreement) =>
    (options.lock ? withOrganisationWrite : withOrganisationRead)(pool, scope, client =>
      readTestChain(client, scope, "payment", { revision: 2, ...options }))
  const incomplete = { status: "incomplete" }
  const original = await load({ baseline: 2 })
  assert.equal(original.status, "ready")
  const { pins, chain } = original
  assert.deepEqual(chain.map(item => item.contract), ["Agreement", "Agreement", "Agreement", "Schedule", "Exceptions"])
  assert.deepEqual(chain[0].links, [
    { to: chain[1].key, type: "definition" }, { to: chain[2].key, type: "exception" }, { to: chain[3].key, type: "obligation" },
  ])
  assert.deepEqual(chain[4].links, [{ to: chain[0].key, type: "obligation" }])
  assert.equal(new Set(chain.map(item => item.key)).size, 5)
  assert.deepEqual(pins.map(pin => pin.revision), [2, 2, 2])
  assert.equal(JSON.stringify(chain).includes("Unrelated"), false)
  assert.deepEqual(await load({ pins: pins.slice(0, 2) }), incomplete)
  assert.deepEqual(await load({ pins: [{ ...pins[0], requestId: randomUUID() }, ...pins.slice(1)] }), incomplete)
  const definition = { baseline: 2, clause: "payment", title: "Reimbursement", role: "supplier",
    expectation: "Recover all costs.", facts: [{ party: "company", kind: "confirmed", text: "We fund costs.", source: "" }] }
  const saved = await withOrganisationWrite(pool, agreement, client => saveContractTest(client, agreement, definition, pins))
  assert.equal(saved.status, "saved")
  const check = (after, model = false, test = saved.test) => withOrganisationRead(pool, agreement, client =>
    testSourcesCurrent(client, agreement, test, pins, after.pins, model, after.chain))
  assert(await check(original))
  assert(!await check(original, false, { ...saved.test, version: 2 }))
  assert(!await check({ chain, pins: [{ ...pins[0], requestId: randomUUID() }, ...pins.slice(1)] }))
  await save(exceptions, 2, exception("Only partial reimbursement under the "))
  const now = await load()
  assert.equal(now.status, "ready")
  assert(!await check(original))
  assert(await check(now))
  assert.deepEqual(now.chain.slice(0, 4), chain.slice(0, 4))
  assert.match(now.chain[4].text, /^Only partial/)
  assert.match(now.chain[4].href, /\?revision=3&clause=payment$/)
  assert.equal(now.chain[4].key, chain[4].key)
  assert.deepEqual(await load({ pins }), original)
  assert.deepEqual(await load({ baseline: 2 }), now)
  await save(agreement, 2, { ...root, acceptance: [text("Inspection is optional.")] })
  assert.deepEqual(await load(), { status: "stale" })
  assert.deepEqual(await load({ revision: 3, baseline: 2 }), original)
  assert.deepEqual(await load({ revision: 3, pins }), original)

  const policy = { enabled: true, provider: "openai", purposes: ["review"], fields: ["question", "document", "deal"],
    projectIds: agreements.map(item => item.projectId), maxBytes: 16384, retentionDays: 30, monthlyPence: 1000, runPence: 100 }
  assert(await saveAiPolicy(pool, agreement, 0, { ...policy, projectIds: policy.projectIds.slice(0, 2) }))
  assert.deepEqual(await load({ revision: 3, model: true }), { status: "denied" })
  const current = await load({ revision: 3 })
  assert(!await check(current, true))
  assert(await saveAiPolicy(pool, agreement, 1, policy))
  assert(await check(current, true))
  const approved = { revision: 3, model: true, pins, lock: true }
  assert.deepEqual(await load(approved), original)

  const email = "chain-editor@example.test"
  const invite = scope => issueProjectInvitation(pool, randomUUID(), scope, { id: randomUUID(), email, role: "editor" })
  assert(await registerProjectInvitee(pool, (await invite(agreement)).token,
    { email, name: "Editor", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD }))
  const { id } = (await listProjectAccess(pool, agreement)).find(item => item.email === email)
  const editor = { ...agreement, actorId: id }
  assert.deepEqual(await load({ revision: 3, pins }, editor), incomplete)
  for (const scope of [schedule, exceptions]) assert(await acceptProjectInvitation(pool, (await invite(scope)).token, id))
  assert.deepEqual(await load(approved, editor), original)
  const grant = (await listProjectAccess(pool, exceptions)).find(item => item.id === id)
  assert(await revokeProjectAccess(pool, exceptions, id, grant.grantVersion))
  assert.deepEqual(await load(approved, editor), incomplete)
  assert.deepEqual(await load({ revision: 3 }, editor), incomplete)

  // A missing target blocks the entire comparison. A removed reference,
  // in contrast, leaves a shorter but valid chain on the current side.
  await save(exceptions, 3, { definitions: [text("No payment clause.")] })
  assert.deepEqual(await load({ revision: 3 }), incomplete)
  assert.deepEqual(await load({ revision: 3, pins }), original)
  await save(agreement, 3, { ...root, payment: [text("Paid in advance.")] })
  const shortened = await load({ revision: 4 })
  assert.equal(shortened.chain.length, 1)
  assert(await check(shortened, true))
  assert(await saveAiPolicy(pool, agreement, 2, { ...policy, projectIds: [agreement.projectId] }))
  assert(!await check(shortened, true))
  assert(await check(shortened))
  assert.deepEqual(await load({ revision: 4, pins }), original)
  await save(agreement, 4, { payment: [internal("definitions")] })
  assert.deepEqual(await load({ revision: 5 }), incomplete)
  const ids = Array.from({ length: 100 }, () => "clause-" + randomUUID())
  await save(agreement, 5, {
    payment: ids.map(id => internal(id)),
    ...Object.fromEntries(ids.map(id => [id, [text("Term.")]])),
  })
  assert.deepEqual(await load({ revision: 6 }), { status: "size" })

  // An inserted clause changes the printed label but not the linked obligation.
  const terms = { payment: [text("Pay on acceptance under "), internal("acceptance")], acceptance: [text("Inspect within 3 days.")] }
  await save(agreement, 6, terms)
  const earlier = await load({ revision: 7 })
  await save(agreement, 7, { payment: terms.payment, services: [text("Design.")], acceptance: terms.acceptance })
  const latest = await load({ revision: 8 })
  const [a, b] = [earlier.chain[0], latest.chain[0]]
  assert.equal(a.text, "Pay on acceptance under Clause 2")
  assert.equal(b.text, "Pay on acceptance under Clause 3")
  assert.equal(passageChange(a, b), "renumbered")
  const response = JSON.stringify({ summary: "Acceptance changed.", findings: [{
    change: "weaker", reason: "The reference number increased.", company: "Wait longer.", client: "More time.",
    next: "Check the delay.", evidence: [{ side: "before", key: "C1", quote: a.text }, { side: "after", key: "C1", quote: b.text }],
  }] })
  assert.equal(parseTestAssessment(response, definition, { before: earlier.chain, after: latest.chain }), null)
  await save(agreement, 8, { ...terms, payment: [text("Pay in 60 days under "), internal("acceptance")] })
  assert.equal(passageChange(a, (await load({ revision: 9 })).chain[0]), "changed")
} finally {
  await pool.end()
}
