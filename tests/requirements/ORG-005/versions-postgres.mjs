// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import {
  createOrganisationClient, linkProjectClient, listProjectClientLinks, unlinkProjectClient,
} from "../../../src/server/clients.ts"
import { createContract } from "../../../src/server/contracts.ts"
import { readDashboardProfiles } from "../../../src/server/memory-profiles.ts"
import { createOrganisation, listOrganisations, withOrganisationRead, withOrganisationWrite } from "../../../src/server/organisations.ts"
import { manageMemory, readMemory } from "../../../src/server/party-memory.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { issueProjectInvitation, registerProjectInvitee } from "../../../src/server/project-invitations.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"

const fixture = new URL(process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL)
assert.equal(fixture.hostname, "127.0.0.1")
assert.equal(fixture.username, "crossclause_app")
const pool = new Pool({ connectionString: fixture.href })
fixture.username = "postgres"
fixture.password = "crossclause-synthetic-tests"
const admin = new Pool({ connectionString: fixture.href })
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const profiles = scope => withOrganisationRead(pool, scope, client => readDashboardProfiles(client, scope))
const empty = { clients: [], facts: [], conflicts: [] }
const ref = ({ id, version }) => ({ id, version })
const remember = (scope, fact, previous) => manageMemory(pool, scope, {
  action: "remember", fact, ...(previous && { ref: ref(previous) }),
})
const countVersions = (scope, id) => withOrganisationRead(pool, scope, async client => {
  await readMemory(client, scope)
  return (await client.query("SELECT FROM crossclause.party_memory_version WHERE fact_id = $1", [id])).rowCount
})

try {
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const owner = { actorId, organisationId }
  const project = () => ({ ...owner, projectId: randomUUID(), contractId: randomUUID() })
  const [first, second, third, noAgreement] = [project(), project(), project(), project()]
  const other = { ...first, organisationId: randomUUID() }
  const clientId = randomUUID()
  const namesake = randomUUID()
  const name = "Northbank"
  assert(await createOrganisation(pool, other, "Other business"))
  for (const scope of [first, second, third, noAgreement, other]) {
    assert(await createProject(pool, scope, scope.projectId, "Services"))
    if (scope !== noAgreement) assert(await createContract(pool, scope, "Terms"))
  }
  assert(await createContract(pool, { ...first, contractId: randomUUID() }, "Renewal"))
  for (const [scope, id] of [[first, clientId], [third, namesake], [other, clientId]]) {
    assert(await createOrganisationClient(pool, scope, id, name))
    assert(await linkProjectClient(pool, scope, id))
  }
  for (const scope of [second, noAgreement]) assert(await linkProjectClient(pool, scope, clientId))

  const client = { clientId, kind: "unknown", text: "The client may trade overseas.", source: "Private note" }
  const [original] = (await remember(first, client)).facts
  const company = { clientId: null, kind: "confirmed", text: "We operate from London.", source: "Minute" }
  const office = (await remember(second, company)).facts.find(fact => !fact.clientId)
  const revised = { ...client, kind: "confirmed", text: "The client trades in France.", source: "Email" }
  const [a, b] = await Promise.all([first, second].map(scope => remember(scope, revised, original)))
  assert.deepEqual([a.status, b.status].sort(), ["memory", "stale"])
  const replacement = (a.facts ?? b.facts).find(fact => fact.clientId)
  assert.equal(replacement.version, 2)

  // A rolled back correction must not consume a revision or leave a copy.
  await assert.rejects(withOrganisationWrite(pool, first, async connection => {
    await readMemory(connection, first, true)
    const result = await connection.query("UPDATE crossclause.party_memory SET source = 'Discard' WHERE fact_id = $1", [original.id])
    assert.equal(result.rowCount, 1)
    throw Error("Roll back")
  }), /Roll back/)
  assert.equal(await countVersions(second, original.id), 1)
  const current = (await remember(first, { ...revised, source: "Board record" }, replacement)).facts.find(fact => fact.clientId)
  assert.equal(current.version, 3)
  await remember(third, { ...client, clientId: namesake })
  const dashboard = await profiles(owner)
  assert.deepEqual(dashboard.clients, [clientId, namesake].sort().map(id => ({ id, name })))
  assert.equal(dashboard.facts.length, 3)
  assert.deepEqual(dashboard.facts.find(fact => fact.id === office.id).history, [])
  const { projectId, contractId, history, ...fact } = dashboard.facts.find(entry => entry.id === current.id)
  assert.deepEqual(fact, current)
  assert.deepEqual(history, [replacement, original])
  assert.equal(await countVersions({ ...owner, projectId, contractId }, current.id), 2)
  assert.equal(await countVersions(third, current.id), 0)
  assert.equal(await countVersions(other, current.id), 0)
  assert.deepEqual((await profiles(other)).facts, [])
  // Simulate an installation whose original company fact was already at
  // revision seven when capture started. No copies can be inferred for 1–6.
  await admin.query(`
    INSERT INTO crossclause.party_memory (organisation_id, actor_id, slot, version, updated_at, kind, statement, source)
    VALUES ($1, $2, 1, 7, '2026-01-01 10:00:00.123456+00', 'confirmed', 'Early statement', 'Original file')
  `, [other.organisationId, actorId])
  const [legacy] = (await manageMemory(pool, other, { action: "memory" })).facts
  assert.deepEqual((await profiles(other)).facts[0].history, [])
  assert.equal((await remember(other, company, legacy)).status, "memory")
  assert.deepEqual((await profiles(other)).facts[0].history, [legacy])
  assert.equal(await withOrganisationRead(pool, first, async connection =>
    (await connection.query("SELECT FROM crossclause.party_memory_version")).rowCount), 0)

  const email = "editor@example.test"
  const invite = await issueProjectInvitation(pool, randomUUID(), second, { id: randomUUID(), email, role: "editor" })
  assert(await registerProjectInvitee(pool, invite.token, { name: "Editor", email, password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD }))
  const grant = (await listProjectAccess(pool, second)).find(item => item.email === email)
  const editor = { ...second, actorId: grant.id }
  assert.deepEqual((await profiles(editor)).facts, [])
  assert.equal(await countVersions(editor, current.id), 0)
  const [personal] = (await remember(editor, client)).facts
  await remember(editor, revised, personal)
  assert.deepEqual((await profiles(editor)).facts[0].history, [personal])
  assert.deepEqual(await profiles(owner), dashboard)
  assert(await revokeProjectAccess(pool, second, grant.id, grant.grantVersion))
  assert.deepEqual(await profiles(editor), empty)
  assert.equal(await countVersions(editor, personal.id), 0)

  const [{ associationId }] = await listProjectClientLinks(pool, first)
  assert(await unlinkProjectClient(pool, first, clientId, randomUUID(), associationId))
  assert.equal(await countVersions(first, current.id), 0)
  assert.equal((await profiles(owner)).facts.find(entry => entry.id === current.id).projectId, second.projectId)
  assert.equal(await setProjectArchived(pool, second, 1, true), "saved")
  const hidden = await profiles(owner)
  assert.deepEqual(hidden.clients, [{ id: namesake, name }])
  assert.equal(hidden.facts.length, 2)
  assert(!hidden.facts.some(entry => entry.id === current.id))
  assert.equal(await countVersions(second, current.id), 0)
  assert.equal(await setProjectArchived(pool, second, 2, false), "saved")
  assert.deepEqual((await profiles(owner)).facts.find(entry => entry.id === current.id).history, history)
  assert.equal((await manageMemory(pool, second, { action: "forget", ref: ref(current) })).status, "memory")
  assert.equal(await countVersions(second, current.id), 0)
  assert.equal((await admin.query("SELECT FROM crossclause.party_memory_version WHERE fact_id = $1", [current.id])).rowCount, 0)
  assert(!(await profiles(owner)).facts.some(entry => entry.id === current.id))
  for (const scope of [first, second, third]) {
    assert.equal(await setProjectArchived(pool, scope, scope === second ? 3 : 1, true), "saved")
  }
  assert.deepEqual(await profiles(owner), empty)
} finally {
  await Promise.all([pool.end(), admin.end()])
}
