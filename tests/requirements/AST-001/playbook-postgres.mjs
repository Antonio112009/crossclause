// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mock } from "node:test"
import { Pool } from "pg"
import { managePlaybooks } from "../../../src/server/agent-playbooks.ts"
import { createOrganisationClient, linkProjectClient, listProjectClientLinks, unlinkProjectClient } from "../../../src/server/clients.ts"
import { changeContractDraftingBrief, createContract } from "../../../src/server/contracts.ts"
import { createOrganisation, listOrganisations, withOrganisationRead } from "../../../src/server/organisations.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { issueProjectInvitation, registerProjectInvitee } from "../../../src/server/project-invitations.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"

const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const secret = randomUUID()
const clientId = randomUUID()
const id = randomUUID()
const input = {
  name: "Private delivery plan", goal: "Check the deadlines and remedies.", clientId, contractType: "Supply",
  role: "supplier", profile: "difficult", steps: ["integrity", "attack", "review"], pause: "high",
  rules: [{ name: "Unilateral exit", mode: "forbidden", phrase: "terminate without notice", severity: "high" }],
}
const request = (scope, command = { action: "list" }, key = secret) => managePlaybooks(pool, scope, key, command)
const create = { action: "save", id, version: 0, input }
const load = { action: "load", id, version: 1 }
const remove = { action: "delete", id, version: 1 }
const update = { ...create, version: 1, input: { ...input, pause: "each" } }

async function stored(scope, provideContext = true) {
  return withOrganisationRead(pool, scope, async client => {
    if (provideContext) await client.query(`
      SELECT set_config('crossclause.playbook_project_id', $1, true),
        set_config('crossclause.playbook_contract_id', $2, true)
    `, [scope.projectId, scope.contractId])
    return (await client.query("SELECT sealed, client_id FROM crossclause.agent_playbook WHERE playbook_id = $1", [id])).rows
  })
}

const transport = mock.method(globalThis, "fetch", () => { throw Error("Unexpected network operation") })
try {
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const owner = { actorId, organisationId, projectId: randomUUID(), contractId: randomUUID() }
  const linked = { ...owner, projectId: randomUUID(), contractId: randomUUID() }
  const unrelated = { ...owner, projectId: randomUUID(), contractId: randomUUID() }
  const separate = { ...owner, organisationId: randomUUID() }
  assert(await createOrganisation(pool, separate, "Isolated"))
  for (const scope of [owner, linked, unrelated, separate]) {
    assert(await createProject(pool, scope, scope.projectId, "Shop"))
    assert(await createContract(pool, scope, "Delivery", scope === owner ? { id: "nda", version: 1 } : undefined))
  }
  assert(await createOrganisationClient(pool, owner, clientId, "Outlet"))
  for (const scope of [owner, linked]) assert(await linkProjectClient(pool, scope, clientId))
  const namesake = randomUUID()
  assert(await createOrganisationClient(pool, owner, namesake, "Outlet"))
  assert(await linkProjectClient(pool, unrelated, namesake))
  assert.equal((await request(owner)).data.contractType, "Non-Disclosure Agreement (NDA)")
  assert.equal((await changeContractDraftingBrief(pool, owner, {
    requestId: randomUUID(), base: 1, brief: { transactionType: "Supply" },
  })).status, "saved")
  const email = "playbook-editor@example.test"
  const invitation = await issueProjectInvitation(pool, randomUUID(), linked, { id: randomUUID(), email, role: "editor" })
  assert(await registerProjectInvitee(pool, invitation.token, {
    name: "Editor", email, password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD,
  }))
  const editor = (await listProjectAccess(pool, linked)).find(person => person.email === email)
  const colleague = { ...linked, actorId: editor.id }

  for (const bad of [
    { ...load, version: 0 }, { ...create, version: 1.5 }, { ...create, approval: "old" },
    { ...create, input: { ...input, steps: ["review", "review"] } },
    { ...create, input: { ...input, memory: [{ id, version: 1 }] } },
    { ...create, input: { ...input, rules: [{ ...input.rules[0], phrase: "" }] } },
  ]) assert.equal((await request(owner, bad)).status, "invalid")
  assert.equal((await request({ ...owner, contractId: randomUUID() }, create)).status, "denied")
  assert.equal((await request(unrelated, create)).status, "denied")
  assert.equal((await request(owner, create)).data.contractType, "Supply")
  assert.equal((await request(owner, create)).status, "changed")
  const { items, clients } = (await request(linked, load)).data
  assert.deepEqual(clients, [{ id: clientId, name: "Outlet" }])
  assert.equal(items.length, 1)
  assert(Number.isFinite(Date.parse(items[0].updatedAt)))
  assert.deepEqual(items[0], { ...input, id, version: 1, updatedAt: items[0].updatedAt })
  const [{ sealed }] = await stored(linked)
  for (const value of [input.name, input.goal, input.rules[0].phrase]) assert(!sealed.includes(value))
  assert.deepEqual(await stored(linked, false), [])
  assert.deepEqual((await request(owner, undefined, randomUUID())).data.items, [])
  for (const hidden of [unrelated, separate, colleague]) {
    assert.deepEqual(await stored(hidden), [])
    assert.deepEqual((await request(hidden)).data.items, [])
    for (const attempt of [load, remove, { ...update, input: { ...input, clientId: null } }]) {
      assert.equal((await request(hidden, attempt)).status, "changed")
    }
  }
  const copy = { ...create, id: randomUUID(), input: { ...input, name: "Company copy", clientId: null } }
  assert.equal((await request(linked, copy)).data.items.length, 2)
  assert.deepEqual((await request(unrelated)).data.items.map(item => item.id), [copy.id])
  assert.deepEqual((await request(separate)).data.items, [])
  assert.deepEqual((await request(colleague)).data.items, [])
  assert.equal((await request(colleague, create)).status, "ok")
  assert.equal((await request(colleague)).data.items.length, 1)
  assert(await revokeProjectAccess(pool, linked, editor.id, editor.grantVersion))
  assert.equal((await request(colleague, load)).status, "denied")
  assert.deepEqual(await stored(colleague), [])
  const [{ associationId }] = await listProjectClientLinks(pool, linked)
  assert(await unlinkProjectClient(pool, linked, clientId, randomUUID(), associationId))
  assert.equal((await request(linked, load)).status, "changed")
  assert.deepEqual(await stored(linked), [])
  assert.equal((await request(linked, remove)).status, "changed")
  const edits = await Promise.all([request(owner, update), request(owner, update)])
  assert.deepEqual(edits.map(item => item.status).sort(), ["changed", "ok"])
  for (const command of [load, remove, update]) assert.equal((await request(owner, command)).status, "changed")
  const current = (await request(owner, { ...load, version: 2 })).data.items.find(item => item.id === id)
  assert.equal(current.pause, "each")
  assert.deepEqual(current.steps, input.steps)
  assert.equal(await setProjectArchived(pool, owner, 1, true), "saved")
  assert.equal((await request(owner)).status, "denied")
  assert.equal((await request(owner, { ...remove, version: 2 })).status, "denied")
  assert.deepEqual(await stored(owner), [])
  assert.equal(await setProjectArchived(pool, owner, 2, false), "saved")
  assert.equal((await request(owner, { ...remove, version: 2 })).status, "ok")
  assert.deepEqual(await stored(owner), [{ sealed: null, client_id: null }])
  assert.equal((await request(owner, create)).status, "changed")
  assert.deepEqual((await request(owner)).data.items.map(item => item.id), [copy.id])
  process.env.CROSSCLAUSE_LOCAL_CHAT = "0"
  assert.equal((await request(owner)).status, "denied")
  assert.equal((await request(owner, copy)).status, "denied")
  assert.equal(transport.mock.callCount(), 0)
} finally {
  transport.mock.restore()
  await pool.end()
}
