// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import {
  createOrganisationClient, linkProjectClient, listProjectClientLinks, unlinkProjectClient,
} from "../../../src/server/clients.ts"
import { createContract, saveContract } from "../../../src/server/contracts.ts"
import { runContractTest } from "../../../src/server/contract-tests.ts"
import { memoryTargets } from "../../../src/server/memory-targets.ts"
import { createOrganisation, listOrganisations, withOrganisationRead } from "../../../src/server/organisations.ts"
import { manageMemory, readMemory } from "../../../src/server/party-memory.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { issueProjectInvitation, registerProjectInvitee } from "../../../src/server/project-invitations.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"

const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const clientId = randomUUID()
const ref = ({ id, version }) => ({ id, version })
const href = scope => `/workspace/${scope.organisationId}/projects/${scope.projectId}/contracts/${scope.contractId}`
const check = (scope, suggestions, customer = clientId) => withOrganisationRead(pool, scope, async client => {
  await readMemory(client, scope)
  return memoryTargets(client, scope, customer, suggestions)
})
async function save(scope, base, id, message) {
  const clause = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: message }] }] }
  const draft = { order: [id], clauses: { [id]: clause } }
  assert.equal((await saveContract(pool, scope, { base, draft, requestId: randomUUID() })).revision, base + 1)
}

try {
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const start = { actorId, organisationId, projectId: randomUUID(), contractId: randomUUID() }
  const linked = { ...start, projectId: randomUUID(), contractId: randomUUID() }
  const unrelated = { ...start, projectId: randomUUID(), contractId: randomUUID() }
  const other = { ...start, organisationId: randomUUID() }
  assert(await createOrganisation(pool, other, "Separate business"))
  for (const [scope, title] of [[start, "Current"], [linked, "Schedule"], [unrelated, "Insurance"], [other, "Hidden"]]) {
    assert(await createProject(pool, scope, scope.projectId, title + " project"))
    assert(await createContract(pool, scope, title))
    await save(scope, 1, "services", scope === linked ? "Provide equipment." : "Insurance must cover equipment.")
  }
  assert(await createOrganisationClient(pool, start, clientId, "Northbank"))
  const namesake = randomUUID()
  assert(await createOrganisationClient(pool, unrelated, namesake, "Northbank"))
  assert(await linkProjectClient(pool, unrelated, namesake))
  for (const scope of [start, linked]) assert(await linkProjectClient(pool, scope, clientId))
  const prior = { text: "No insurance.", source: "Private note", kind: "confirmed", clientId: null }
  const customer = { ...prior, clientId, text: "No existing lease." }
  const remember = (fact, reference) => manageMemory(pool, start, {
    action: "remember", fact, ...(reference && { ref: reference }),
  })
  const [initial] = (await remember(prior)).facts
  const tenant = (await remember(customer)).facts.find(item => item.clientId)
  const definition = {
    title: "Coverage", clause: "services", role: "supplier", expectation: "Review exposure.", baseline: 2,
    facts: [initial, tenant].map(item => ({ party: item.clientId ? "client" : "company", text: item.text,
      kind: item.kind, source: item.source, memory: ref(item) })),
  }
  for (const title of ["Coverage", "Other test"]) {
    const result = await runContractTest(pool, linked, "synthetic-secret", {
      action: "save", revision: 2, definition: { ...definition, title },
    })
    assert.equal(result.status, "saved")
  }
  // Both test snapshots predate the current memory version.
  const corrected = (await remember({ ...prior, text: "Insurance renewal pending." }, ref(initial))).facts
    .find(item => item.id === initial.id)
  const company = { party: "company", text: "Страховка оформлена.", quote: "We have insurance.", matches: [ref(corrected)] }
  const client = { party: "client", text: "Review insurance.", quote: "Insurance may be required.", matches: [ref(tenant)] }
  const possible = { ...client, text: "New premises.", quote: "New premises.", matches: [] }
  const none = { ...company, text: "The company will have this.", quote: "The company will have this.", matches: [] }
  const suggestions = [company, client, possible, none]
  const ids = ({ projectId, contractId }) => ({ projectId, contractId })
  const refresh = async (targets, editor = start) => (await manageMemory(pool, editor, { action: "memory", targets })).status
  const clientTarget = { ...ids(linked), clientId }
  const companyTarget = { ...ids(linked), clientId: null }
  assert.equal(await refresh([clientTarget, companyTarget]), "memory")
  assert.equal(await refresh([{ ...ids(unrelated), clientId }]), "denied")
  assert.equal(await refresh([{ ...clientTarget, projectId: "invalid" }]), "invalid")
  assert.equal(await refresh(Array(41).fill(companyTarget)), "invalid")
  const direct = { ...ids(linked), title: "Schedule", project: "Schedule project", href: href(linked) + "?clause=services#checks",
    reason: "linked", test: "Coverage" }
  const wording = { ...ids(start), title: "Current", project: "Current project", href: href(start) + "?clause=services",
    reason: "wording", term: "insurance" }
  const [ourTests, clientTests, contextual, empty] = await check(start, suggestions)
  assert.deepEqual(ourTests, [direct, wording, { ...wording, ...ids(unrelated), title: "Insurance", project: "Insurance project",
    href: href(unrelated) + "?clause=services" }])
  assert.deepEqual(clientTests, [direct, wording])
  assert.deepEqual(contextual.map(t => [t.reason, t.href]), [["client", href(start)], ["client", href(linked)]])
  assert.deepEqual(empty, [])
  assert.deepEqual(await check(start, [possible], null), [[]])
  assert.deepEqual(await check(start, [company], randomUUID()), [[]])
  assert.deepEqual(await check(start, []), [])

  // Another editor with the very same project cannot read our test or other projects.
  const email = "editor@example.test"
  const invite = await issueProjectInvitation(pool, randomUUID(), linked, { id: randomUUID(), email, role: "editor" })
  assert(await registerProjectInvitee(pool, invite.token, { name: "Editor", email, password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD }))
  const editor = (await listProjectAccess(pool, linked)).find(item => item.email === email)
  const colleague = { ...linked, actorId: editor.id }
  assert.equal(await refresh([{ ...ids(start), clientId: null }], colleague), "denied")
  assert.deepEqual(await check(colleague, [company, possible]), [[], [
    { ...ids(linked), title: "Schedule", project: "Schedule project", href: href(linked), reason: "client" },
  ]])
  assert(await revokeProjectAccess(pool, linked, editor.id, editor.grantVersion))
  assert.deepEqual(await check(colleague, [possible]), [[]])

  // A removed clause still has a dependent test, but no live clause anchor.
  await save(linked, 2, "payment", "Payment on receipt.")
  assert.deepEqual((await check(start, [company]))[0][0], { ...direct, href: href(linked) + "#checks" })
  const [{ associationId }] = await listProjectClientLinks(pool, linked)
  assert(await unlinkProjectClient(pool, linked, clientId, randomUUID(), associationId))
  assert.equal(await refresh([clientTarget]), "denied")
  assert.equal(await refresh([companyTarget]), "memory")
  assert.deepEqual(await check(start, [client]), [[wording]])
  assert.equal(await setProjectArchived(pool, linked, 1, true), "saved")
  assert.equal(await refresh([companyTarget]), "denied")
  assert.deepEqual(await check(start, [company]), [ourTests.slice(1)])
  assert.deepEqual(await check(linked, [company], null), [[]])
  for (let n = 1; n <= 6; n++) {
    assert(await createContract(pool, { ...start, contractId: randomUUID() }, "Согласование " + n))
  }
  const [shortlist] = await check(start, [{ ...none, text: "Согласование", quote: "Согласование" }], null)
  assert.deepEqual(shortlist.map(item => item.title), [1, 2, 3, 4, 5].map(n => "Согласование " + n))
  assert(shortlist.every(item => item.reason === "wording" && item.term === "согласование" && !item.href.includes("?")))
} finally {
  await pool.end()
}
