// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { referenceVariable } from "../../../src/lib/contract-references.ts"
import { proposalRoutes } from "../../../src/lib/proposal-impact.ts"
import { linkContractClause } from "../../../src/server/contract-references.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listOrganisations } from "../../../src/server/organisations.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { acceptProjectInvitation, issueProjectInvitation, registerProjectInvitee } from "../../../src/server/project-invitations.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"
import { readProposalImpact } from "../../../src/server/proposal-impact.ts"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const location = ({ projectId, contractId }, clause = "payment", revision = 2) => ({ projectId, contractId, clause, revision })
const text = value => ({ type: "text", text: value })
const link = id => ({ type: "textVariable", attrs: referenceVariable(id, "the agreement") })
const internal = target => ({ type: "reference", attrs: { target, relationship: "exception" } })
async function save(scope, content, base = 1) {
  const clauses = Object.fromEntries(Object.entries(content).map(([id, parts]) => [id, {
    type: "doc", attrs: { title: "Terms" }, content: [{ type: "paragraph", content: parts }],
  }]))
  const draft = { order: Object.keys(clauses), clauses }
  assert.equal((await saveContract(pool, scope, { base, requestId: randomUUID(), draft })).revision, base + 1)
}

try {
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const owner = { organisationId, actorId }
  const documents = []
  for (const title of ["Master", "Schedule", "Annex", "Addendum"]) {
    const scope = { ...owner, projectId: randomUUID(), contractId: randomUUID() }
    assert(await createProject(pool, scope, scope.projectId, title))
    assert(await createContract(pool, scope, title))
    documents.push(scope)
  }
  const [master, schedule, annex, addendum] = documents
  const [a, b, c, d] = documents.map(() => randomUUID())
  await save(master, {
    payment: [text("Payment within 14 days, subject to "), link(a)],
    acceptance: [text("Except as stated in "), internal("payment")],
    termination: [{ ...text("Acceptance survives termination."), marks: [
      { type: "dependency", attrs: { target: "acceptance", relationship: "obligation" } },
    ] }],
    services: [text("Unrelated services.")],
  })
  await save(schedule, { payment: [text("Pay as required by "), link(b)] })
  await save(annex, { payment: [text("The deadline follows "), link(c)], services: [text("Payment within 14 days.")] })
  await save(addendum, { payment: [text("Evidence required by "), link(d)] })
  for (const [source, target, id] of [[master, addendum, a], [schedule, master, b], [annex, schedule, c], [addendum, annex, d]]) {
    assert(await linkContractClause(pool, source, { ...location(target), id, relationship: "precedence", wording: "the agreement" }))
  }
  const roots = [location(master), location(schedule)]
  const scan = (items = roots, scope = owner) => readProposalImpact(pool, scope, items)
  const initial = await scan()
  assert.equal(initial.status, "ready")
  assert.equal(initial.limited, false)
  const routes = proposalRoutes(roots, initial)
  assert.deepEqual(routes.changed.map(row => row.contract), ["Master", "Schedule"])
  assert.deepEqual(routes.within, [{ from: 1, to: 0, types: ["precedence"] }])
  const paths = routes.checks.map(({ row, path }) => [row.contract, row.clause, path.map(link => link.types[0])])
  assert.equal(paths.length, 4)
  assert.deepEqual(paths.find(row => row[1] === "termination"), ["Master", "termination", ["obligation", "exception"]])
  assert.deepEqual(paths.find(row => row[0] === "Addendum"), ["Addendum", "payment", ["precedence", "precedence"]])
  assert.equal(initial.links.length, 6)
  assert(initial.locations.every(row => row.href.endsWith("/" + row.contractId + "?revision=2&clause=" + row.clause)))
  assert(!JSON.stringify(initial).includes("services"))
  for (const doc of documents) assert.equal((await readContract(pool, doc)).revision, 2)
  for (const bad of [[], [null], [roots[0], roots[0]], [location(master, "missing")], [location(master, "payment", 0)]]) {
    assert.deepEqual(await scan(bad), { status: "invalid" })
  }
  assert.deepEqual(await scan([location(master, "definitions")]), { status: "stale" })
  assert.deepEqual(await scan([location(master, "payment", 1)]), { status: "stale" })
  assert.deepEqual(await scan(roots, { ...owner, actorId: randomUUID() }), { status: "unavailable" })

  const email = "preview-editor@example.test"
  const invite = doc => issueProjectInvitation(pool, randomUUID(), doc, { id: randomUUID(), email, role: "editor" })
  assert(await registerProjectInvitee(pool, (await invite(master)).token,
    { email, name: "Editor", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD }))
  const { id } = (await listProjectAccess(pool, master)).find(item => item.email === email)
  const editor = { ...owner, actorId: id }
  for (const doc of [schedule, annex, addendum]) assert(await acceptProjectInvitation(pool, (await invite(doc)).token, id))
  assert.deepEqual(await scan(roots, editor), initial)
  const grant = (await listProjectAccess(pool, schedule)).find(item => item.id === id)
  assert(await revokeProjectAccess(pool, schedule, id, grant.grantVersion))
  assert.deepEqual(await scan(roots, editor), { status: "unavailable" })
  const visible = await scan([roots[0]], editor)
  assert.equal(visible.status, "ready")
  assert.deepEqual(visible.locations.map(row => row.clause), ["payment", "acceptance", "termination"])
  assert(!JSON.stringify(visible).includes(schedule.contractId))
  assert.equal(await setProjectArchived(pool, schedule, 1, true), "saved")
  assert.deepEqual(await scan([roots[0]]), visible)
  assert.equal(await setProjectArchived(pool, schedule, 2, false), "saved")
  assert.deepEqual(await scan(), initial)

  // Remove the live reference without deleting the historical registration.
  // The two further agreements must disappear along with that edge.
  await save(schedule, { payment: [text("Recurring payment.")] }, 2)
  assert.deepEqual(await scan(), { status: "stale" })
  assert.deepEqual(await scan([roots[0]]), visible)

  const many = Array.from({ length: 300 }, () => ["clause-" + randomUUID(), [internal("payment")]])
  await save(schedule, { payment: [text("Fee.")], ...Object.fromEntries(many) }, 3)
  const wide = await scan([location(schedule, "payment", 4)])
  assert.equal(wide.status, "ready")
  assert.equal(wide.limited, true)
  assert.equal(wide.locations.length, 300)
  assert.equal(wide.links.length, 299)
} finally {
  await pool.end()
}
