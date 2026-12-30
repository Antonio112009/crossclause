// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { createContract, readContract } from "../../../src/server/contracts.ts"
import { runContractTest } from "../../../src/server/contract-tests.ts"
import {
  createOrganisationClient, linkProjectClient, listProjectClientLinks, unlinkProjectClient,
} from "../../../src/server/clients.ts"
import { createOrganisation, listOrganisations, withOrganisationRead, withOrganisationWrite } from "../../../src/server/organisations.ts"
import { manageMemory, readMemory } from "../../../src/server/party-memory.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { issueProjectInvitation, registerProjectInvitee } from "../../../src/server/project-invitations.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"

const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const read = scope => manageMemory(pool, scope, { action: "memory" })
const remember = (scope, fact, ref) => manageMemory(pool, scope, { action: "remember", fact, ...(ref && { ref }) })
const forget = (scope, ref) => manageMemory(pool, scope, { action: "forget", ref })
const reference = ({ id, version }) => ({ id, version })
const denied = { status: "denied" }
const invalid = { status: "invalid" }
const stale = { status: "stale" }
const company = { clientId: null, text: "We have no insurance.", kind: "confirmed", source: "Board minute" }

async function member(scope, role) {
  const email = role + "@example.test"
  const invite = await issueProjectInvitation(pool, randomUUID(), scope, { id: randomUUID(), email, role })
  assert(await registerProjectInvitee(pool, invite.token, { name: role, email, password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD }))
  const { id, grantVersion } = (await listProjectAccess(pool, scope)).find(member => member.email === email)
  return { ...scope, actorId: id, grantVersion }
}

try {
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const first = { actorId, organisationId, projectId: randomUUID(), contractId: randomUUID() }
  const second = { ...first, projectId: randomUUID(), contractId: randomUUID() }
  const other = { ...first, organisationId: randomUUID() }
  assert(await createOrganisation(pool, other, "Separate business"))
  for (const scope of [first, second, other]) {
    assert(await createProject(pool, scope, scope.projectId, "Studio"))
    assert(await createContract(pool, scope, "Terms"))
  }
  const clientId = randomUUID()
  const namesake = randomUUID()
  const name = "Northbank"
  for (const [scope, id] of [[first, clientId], [second, namesake], [other, clientId]]) {
    assert(await createOrganisationClient(pool, scope, id, name))
    assert(await linkProjectClient(pool, scope, id))
  }
  const customer = { clientId, text: "May trade abroad.", kind: "unknown", source: "" }
  const personal = await remember(first, { ...company, text: "  " + company.text, source: company.source + "\n" })
  assert.equal(personal.status, "memory")
  assert.deepEqual(personal.clients, [{ id: clientId, name }])
  const [original] = personal.facts
  assert.deepEqual(original, { ...company, version: 1, id: original.id, updated: original.updated })
  assert(Number.isFinite(Date.parse(original.updated)))
  const created = await remember(first, customer)
  const saved = created.facts.find(f => f.clientId === clientId)
  assert.equal(saved.version, 1)
  assert.deepEqual((await read(second)).facts, [original])
  assert.deepEqual((await read(other)).facts, [])
  assert.deepEqual(await remember(second, customer), denied)
  assert.deepEqual(await forget(second, reference(saved)), stale)
  assert.deepEqual(await forget(other, reference(saved)), stale)
  assert.deepEqual(await remember(first, company, reference(saved)), stale)
  assert.deepEqual(await remember(first, customer, reference(original)), stale)
  const clause = (await readContract(pool, first)).draft.order[0]
  const fact = { party: "client", kind: saved.kind, text: saved.text, source: saved.source, memory: reference(saved) }
  const definition = { clause, role: "supplier", title: "Geography", baseline: 1,
    expectation: "Verify the permitted territory before delivery.", facts: [fact] }
  const link = (scope, patch = {}) => runContractTest(pool, scope, "synthetic-secret", {
    action: "save", revision: 1, definition: { ...definition, facts: [{ ...fact, ...patch }] },
  })
  for (const patch of [{ text: "Altered" }, { source: "Unexpected" }, { kind: "confirmed" }, { party: "company" }]) {
    assert.deepEqual(await link(first, patch), { status: "memoryChanged" })
  }
  for (const scope of [other, second]) assert.deepEqual(await link(scope), { status: "memoryChanged" })
  const linked = await link(first)
  assert.equal(linked.status, "saved")
  assert.deepEqual(linked.test.definition, definition)
  // Two independently selectable counterparties cannot be passed as a single client.
  const another = randomUUID()
  assert(await createOrganisationClient(pool, first, another, name))
  assert(await linkProjectClient(pool, first, another))
  const extra = (await remember(first, { ...customer, clientId: another })).facts.find(f => f.clientId === another)
  assert.deepEqual(await runContractTest(pool, first, "synthetic-secret", {
    action: "save", revision: 1, definition: { ...definition, facts: [fact, { ...fact, memory: reference(extra) }] },
  }), { status: "memoryChanged" })
  await forget(first, reference(extra))
  const extraLink = (await listProjectClientLinks(pool, first)).find(item => item.id === another)
  assert(await unlinkProjectClient(pool, first, another, randomUUID(), extraLink.associationId))
  for (const memory of [{ ...reference(saved), version: 0 }, { ...reference(saved), version: 1.2 },
    { ...reference(saved), extra: "discard this" }, { id: "invalid", version: 1 }, null]) {
    await assert.rejects(withOrganisationWrite(pool, first, client => client.query(`
      UPDATE crossclause.contract_test SET definition = $2 WHERE test_id = $1
    `, [linked.test.id, JSON.stringify({ ...definition, facts: [{ ...fact, memory }] })])), { code: "23514" })
  }
  assert.deepEqual(await read({ ...first, contractId: randomUUID() }), denied)
  assert.deepEqual(await read({ ...first, projectId: "invalid" }), denied)
  assert.deepEqual(await manageMemory(pool, first, { action: "memory", actorId }), invalid)
  assert.deepEqual(await forget(first, { id: saved.id, version: 0 }), invalid)
  for (const patch of [{ actorId }, { clientId: "" }, { text: " " }, { text: "x".repeat(401) },
    { source: "x".repeat(201) }, { kind: "likely" }, { source: "<script>" }]) {
    assert.deepEqual(await remember(first, { ...company, ...patch }), invalid)
  }

  const editor = await member(first, "editor")
  const reader = await member(first, "reader")
  assert.deepEqual((await read(editor)).facts, [])
  assert.deepEqual(await read(reader), denied)
  assert.deepEqual(await remember(reader, company), denied)
  assert.deepEqual(await forget(editor, reference(original)), stale)
  const privateFact = await remember(editor, company)
  assert.equal(privateFact.facts.length, 1)
  assert.deepEqual(await read(first), created)
  // The table itself must enforce private ownership and the active project link.
  for (const scope of [editor, second, other]) {
    await withOrganisationWrite(pool, scope, async client => {
      await readMemory(client, scope, true)
      for (const sql of ["SELECT FROM crossclause.party_memory", "UPDATE crossclause.party_memory SET kind = 'unknown'",
        "DELETE FROM crossclause.party_memory"]) {
        assert.equal((await client.query(sql + " WHERE fact_id = $1", [saved.id])).rowCount, 0)
      }
    })
  }
  assert.equal(await withOrganisationRead(pool, first, async client =>
    (await client.query("SELECT FROM crossclause.party_memory")).rowCount), 0)
  assert(await linkProjectClient(pool, second, clientId))
  assert.deepEqual((await read(second)).facts, created.facts)
  const writes = await Promise.all([first, second].map((scope, i) =>
    remember(scope, { ...customer, kind: "hypothetical", source: "Account " + i }, reference(saved))))
  assert.deepEqual(writes.map(r => r.status).sort(), ["memory", "stale"])
  const updated = (await read(first)).facts.find(f => f.id === saved.id)
  assert.equal(updated.version, 2)
  assert.equal(updated.kind, "hypothetical")
  assert.deepEqual(await link(first), { status: "memoryChanged" })
  assert.deepEqual(await forget(second, reference(saved)), stale)
  const { associationId } = (await listProjectClientLinks(pool, first)).find(item => item.id === clientId)
  assert(await unlinkProjectClient(pool, first, clientId, randomUUID(), associationId))
  assert.deepEqual((await read(first)).facts, [original])
  assert.deepEqual(await forget(first, reference(updated)), stale)
  assert.deepEqual(await remember(first, customer, reference(updated)), denied)
  assert.deepEqual((await forget(second, reference(updated))).facts, [original])
  assert.deepEqual(await forget(second, reference(updated)), stale)
  assert.deepEqual(await runContractTest(pool, first, "synthetic-secret", { action: "list" }),
    { status: "listed", tests: [linked.test] })

  // Concurrent editors of the same profile can fill only one final slot.
  await withOrganisationWrite(pool, first, async client => {
    await readMemory(client, first, true)
    await client.query(`
      INSERT INTO crossclause.party_memory (organisation_id, client_id, slot, kind, statement, source)
      SELECT $1, NULL, n, 'confirmed', 'Statement ' || n, '' FROM generate_series(2, 99) AS n
    `, [organisationId])
  })
  const competing = await Promise.all([first, second].map(scope => remember(scope, company)))
  assert.deepEqual(competing.map(r => r.status).sort(), ["limit", "memory"])
  assert.equal((await read(first)).facts.length, 100)
  assert.equal((await remember(second, customer)).facts.length, 101)
  assert.equal((await forget(first, reference(original))).facts.length, 99)
  assert.equal((await remember(first, company)).facts.length, 100)
  assert.deepEqual(await forget(first, reference(original)), stale)
  assert.equal(await setProjectArchived(pool, first, 1, true), "saved")
  assert.deepEqual(await read(first), denied)
  assert.deepEqual(await remember(first, company), denied)
  assert.equal((await read(second)).facts.length, 101)
  assert.equal(await setProjectArchived(pool, first, 2, false), "saved")
  assert(await revokeProjectAccess(pool, first, editor.actorId, editor.grantVersion))
  assert.deepEqual(await read(editor), denied)
  assert.deepEqual(await forget(editor, reference(privateFact.facts[0])), denied)
} finally {
  await pool.end()
}
