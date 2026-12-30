// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import {
  createOrganisationClient, linkProjectClient, listProjectClientLinks, unlinkProjectClient,
} from "../../../src/server/clients.ts"
import { createContract } from "../../../src/server/contracts.ts"
import { readConflictLinks } from "../../../src/server/memory-conflicts.ts"
import { listOrganisations, withOrganisationRead, withOrganisationWrite } from "../../../src/server/organisations.ts"
import { manageMemory, readMemory } from "../../../src/server/party-memory.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { issueProjectInvitation, registerProjectInvitee } from "../../../src/server/project-invitations.ts"
import { createProject } from "../../../src/server/projects.ts"

const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const clientId = randomUUID()
const namesake = randomUUID()
const ref = ({ id, version }) => ({ id, version })
const links = scope => withOrganisationRead(pool, scope, async client => {
  await readMemory(client, scope)
  return readConflictLinks(client, scope)
})
try {
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const scope = { actorId, organisationId, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Services"))
  assert(await createContract(pool, scope, "Support"))
  for (const id of [clientId, namesake]) {
    assert(await createOrganisationClient(pool, scope, id, "Acme"))
    assert(await linkProjectClient(pool, scope, id))
  }
  const action = (fact, options = {}) => manageMemory(pool, scope, { action: "remember", fact, ...options })
  const first = { text: "Prepayment required.", source: "Private note", kind: "confirmed", clientId }
  const second = { ...first, text: "Payment on delivery." }
  const [old] = (await action(first)).facts
  const copy = (await action({ ...first, clientId: namesake })).facts.find(item => item.clientId === namesake)
  const peer = (await action({ ...first, text: "No credit." })).facts.find(item => item.text === "No credit.")
  const remember = (conflicts, extra) => action(second, { conflicts, ...extra })
  for (const invalid of [[], [null], [ref(old), ref(old)], [{ ...ref(old), version: 0 }], [old]]) {
    assert.equal((await remember(invalid)).status, "invalid")
  }
  assert.equal((await remember([ref(old)], { ref: ref(peer) })).status, "invalid")
  assert.equal((await remember([ref(old), ref(copy)])).status, "stale")
  assert.equal((await remember([ref(old), { ...ref(peer), version: 2 }])).status, "stale")
  assert.equal((await manageMemory(pool, scope, { action: "memory" })).facts.length, 3)
  assert.deepEqual(await links(scope), [])
  // Direct application-role inserts still require one profile and live versions.
  for (const [target, version] of [[copy.id, 1], [peer.id, 2]]) {
    await assert.rejects(withOrganisationWrite(pool, scope, async client => {
      await readMemory(client, scope)
      await client.query(`
        INSERT INTO crossclause.party_memory_conflict (organisation_id, left_id, right_id, right_version)
        VALUES ($1, $2, $3, $4)
      `, [organisationId, old.id, target, version])
    }), { code: "42501" })
  }
  const saved = (await remember([ref(old), ref(peer)])).facts.find(item => item.text === second.text)
  const match = fact => ({ left: saved.id, right: fact.id, reason: "reported" })
  assert.deepEqual(await links(scope), [match(old), match(peer)].sort((a, b) => a.right.localeCompare(b.right)))

  const email = "colleague@example.test"
  const invite = await issueProjectInvitation(pool, randomUUID(), scope, { id: randomUUID(), email, role: "editor" })
  assert(await registerProjectInvitee(pool, invite.token, { name: "Editor", email, password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD }))
  const editor = (await listProjectAccess(pool, scope)).find(item => item.email === email)
  const colleague = { ...scope, actorId: editor.id }
  assert.deepEqual(await links(colleague), [])
  assert.equal((await manageMemory(pool, colleague, { action: "remember", fact: second, conflicts: [ref(old)] })).status, "stale")

  const updated = (await action(second, { ref: ref(old) })).facts.find(item => item.id === old.id)
  assert.deepEqual(await links(scope), [match(peer)])
  assert.equal((await remember([ref(old)])).status, "stale")
  assert.equal((await manageMemory(pool, scope, { action: "forget", ref: ref(peer) })).status, "memory")
  assert.deepEqual(await links(scope), [])
  const another = (await action(first, { conflicts: [ref(updated)] })).facts.find(item => item.clientId === clientId && item.text === first.text)
  assert.deepEqual(await links(scope), [{ left: another.id, right: updated.id, reason: "reported" }])
  const { associationId } = (await listProjectClientLinks(pool, scope)).find(item => item.id === clientId)
  assert(await unlinkProjectClient(pool, scope, clientId, randomUUID(), associationId))
  assert.deepEqual(await links(scope), [])
  assert.equal((await remember([ref(updated)])).status, "denied")
} finally {
  await pool.end()
}
