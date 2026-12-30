// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import {
  deleteContractTest, listContractTests, readContractTest, saveContractTest,
} from "../../../src/server/contract-test-store.ts"
import { createContract, readContract } from "../../../src/server/contracts.ts"
import {
  createOrganisation, listOrganisations, withOrganisationRead, withOrganisationWrite,
} from "../../../src/server/organisations.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { issueProjectInvitation, registerProjectInvitee } from "../../../src/server/project-invitations.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"

const fixture = new URL(process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL)
assert.equal(fixture.hostname, "127.0.0.1")
assert.equal(fixture.username, "crossclause_app")
const pool = new Pool({ connectionString: fixture.href })
// Only the disposable database operator can perform a purge.
fixture.username = "postgres"
fixture.password = "crossclause-synthetic-tests"
const admin = new Pool({ connectionString: fixture.href })
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const list = scope => withOrganisationRead(pool, scope, client => listContractTests(client, scope))
const read = (scope, test) => withOrganisationRead(pool, scope, client => readContractTest(client, scope, test))
const save = (scope, definition, pins, test) =>
  withOrganisationWrite(pool, scope, client => saveContractTest(client, scope, definition, pins, test))
const remove = (scope, test) => withOrganisationWrite(pool, scope, client => deleteContractTest(client, scope, test))
const denied = { status: "denied" }
const stale = { status: "stale" }

async function invite(owner, role) {
  const email = role + "@example.test"
  const invitation = await issueProjectInvitation(pool, randomUUID(), owner, { id: randomUUID(), email, role })
  assert(await registerProjectInvitee(pool, invitation.token, {
    email, name: "Private " + role, password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD,
  }))
  const member = (await listProjectAccess(pool, owner)).find(person => person.email === email)
  return { ...owner, actorId: member.id, grantVersion: member.grantVersion }
}

async function setup(scope) {
  assert(await createProject(pool, scope, scope.projectId, "Insurance"))
  assert(await createContract(pool, scope, "Services"))
  const { draft } = await readContract(pool, scope)
  const { rows: [pin] } = await withOrganisationRead(pool, scope, client => client.query(`
    SELECT project_id AS "projectId", contract_id AS "contractId", revision, request_id AS "requestId"
    FROM crossclause.contract_revision WHERE (organisation_id, project_id, contract_id) = ($1, $2, $3)
  `, [scope.organisationId, scope.projectId, scope.contractId]))
  const definition = {
    baseline: 1, clause: draft.order[0], title: "Scope of cover", role: "supplier", expectation: "Confirm cover before starting.",
    facts: [
      { party: "client", kind: "confirmed", text: "The client trades in the US.", source: "Client brief" },
      { party: "company", kind: "unknown", text: "We have a policy.", source: "" },
      { party: "company", kind: "hypothetical", text: "Cover starts next month.", source: "Private note" },
    ],
  }
  return { definition, pins: [pin] }
}

try {
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const owner = { actorId, organisationId, projectId: randomUUID(), contractId: randomUUID() }
  const other = { ...owner, organisationId: randomUUID() }
  assert(await createOrganisation(pool, other, "Other company"))
  const { definition, pins } = await setup(owner)
  const separate = await setup(other)
  const editor = await invite(owner, "editor")
  const reader = await invite(owner, "reader")
  const created = await save(editor, definition, pins)
  assert.equal(created.status, "saved")
  const first = created.test
  assert.deepEqual(first.definition, definition)
  assert.equal(first.version, 1)
  assert(Number.isFinite(Date.parse(first.updated)))
  assert(!Object.hasOwn(first, "pins"))
  assert.deepEqual(await list(editor), [first])
  assert.deepEqual(await read(editor, first), { ...first, pins })
  assert.deepEqual(await withOrganisationWrite(pool, editor, client => readContractTest(client, editor, first, true)),
    { ...first, pins })

  // Access to the same agreement, even as an owner, never grants access to the author's test.
  for (const scope of [owner, reader, other]) {
    assert.deepEqual(await list(scope), [])
    assert.equal(await read(scope, first), null)
    assert.deepEqual(await remove(scope, first), scope === reader ? denied : stale)
    assert.deepEqual(await save(scope, definition, pins, first), scope === reader ? denied : stale)
    await withOrganisationWrite(pool, scope, async client => {
      for (const sql of ["SELECT FROM", "DELETE FROM", "UPDATE"]) {
        const change = sql === "UPDATE" ? " SET definition = definition" : ""
        const result = await client.query(`${sql} crossclause.contract_test${change} WHERE test_id = $1`, [first.id])
        assert.equal(result.rowCount, 0)
      }
    })
  }
  assert.deepEqual(await save(reader, definition, pins), denied)
  assert.deepEqual(await save({ ...editor, contractId: randomUUID() }, definition, pins), denied)
  const elsewhere = await save(other, separate.definition, separate.pins)
  assert.equal(elsewhere.status, "saved")
  await assert.rejects(save(editor, { ...definition, facts: [] }, pins), { code: "23514" })
  await assert.rejects(save(editor, { ...definition, result: "Unverified answer" }, pins), { code: "23514" })
  await assert.rejects(save(editor, definition, [{ ...pins[0], quote: "Unapproved text" }]), { code: "23514" })

  const versions = await Promise.all(["A", "B"].map(title => save(editor, { ...definition, title }, pins, first)))
  assert.deepEqual(versions.map(item => item.status).sort(), ["saved", "stale"])
  const next = versions.find(item => item.status === "saved").test
  assert.equal(next.version, 2)
  assert.equal(next.id, first.id)
  assert.deepEqual(await remove(editor, first), stale)
  assert.equal(await read(editor, first), null)
  assert.deepEqual(await read(editor, next), { ...next, pins })

  // Only one concurrent caller can use the final slot. Reusing a slot must not revive a stale removal.
  for (let i = 2; i < 20; i++) assert.equal((await save(editor, { ...definition, title: "Test " + i }, pins)).status, "saved")
  const final = await Promise.all(["One", "Two"].map(title => save(editor, { ...definition, title }, pins)))
  assert.deepEqual(final.map(item => item.status).sort(), ["limit", "saved"])
  assert.equal((await list(editor)).length, 20)
  assert.deepEqual(await remove(editor, next), { status: "deleted" })
  const replacement = (await save(editor, definition, pins)).test
  assert.notEqual(replacement.id, next.id)
  assert.deepEqual(await remove(editor, next), stale)
  assert.deepEqual(await read(editor, replacement), { ...replacement, pins })
  assert.equal((await readContract(pool, editor)).revision, 1)

  assert.equal(await setProjectArchived(pool, owner, 1, true), "saved")
  assert.deepEqual(await list(editor), [])
  assert.deepEqual(await remove(editor, replacement), denied)
  assert.deepEqual(await save(editor, definition, pins, replacement), denied)
  assert.equal(await setProjectArchived(pool, owner, 2, false), "saved")
  assert.deepEqual(await read(editor, replacement), { ...replacement, pins })
  assert(await revokeProjectAccess(pool, owner, editor.actorId, editor.grantVersion))
  assert.equal(await read(editor, replacement), null)
  assert.deepEqual(await list(editor), [])
  assert.deepEqual(await save(editor, definition, pins), denied)
  assert.deepEqual(await remove(editor, replacement), denied)

  const purged = await admin.query(`SELECT crossclause.purge_project_data(organisation_id, project_id, created_at) AS done
    FROM crossclause.project WHERE organisation_id = $1 AND project_id = $2`, [organisationId, owner.projectId])
  assert.equal(purged.rows[0].done, true)
  assert.equal((await admin.query("SELECT FROM crossclause.contract_test WHERE organisation_id = $1", [organisationId])).rowCount, 0)
  assert.deepEqual(await list(other), [elsewhere.test])
} finally {
  await pool.end()
  await admin.end()
}
