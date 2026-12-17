// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import test from "node:test"
import { Pool } from "pg"
import { listOrganisations, readOrganisation, withOrganisationRead } from "../../src/server/organisations.ts"

const actorA = "10000000-0000-4000-8000-000000000001"
const actorB = "10000000-0000-4000-8000-000000000002"
const organisationA = "20000000-0000-4000-8000-000000000001"
const organisationB = "20000000-0000-4000-8000-000000000002"
const scopeA = { actorId: actorA, organisationId: organisationA }

test("ORG-004 a reused Node pool enforces both organisation boundaries and clears failed transactions", async t => {
  const pool = new Pool({ max: 1, connectionTimeoutMillis: 5000 })
  t.after(() => pool.end())

  const initial = await pool.query("SELECT pg_backend_pid() AS pid, session_user")
  assert.equal(initial.rows[0].session_user, "crossclause_app")
  assert.deepEqual(await readOrganisation(pool, scopeA), {
    id: organisationA, name: "Parallel Company", isolated: true, role: "owner",
  })
  assert.deepEqual((await listOrganisations(pool, actorA)).map(value => value.id), [organisationA])
  assert.deepEqual((await listOrganisations(pool, actorB)).map(value => value.id), [organisationB])
  assert.deepEqual(await listOrganisations(pool, "10000000-0000-4000-8000-000000000003"), [])
  assert.equal(await readOrganisation(pool, { actorId: actorA, organisationId: organisationB }), null)
  assert.deepEqual(await readOrganisation(pool, { actorId: actorB, organisationId: organisationB }), {
    id: organisationB, name: "Parallel Company", isolated: true, role: "reader",
  })
  await assert.rejects(readOrganisation(pool, { actorId: "", organisationId: organisationA }), /Invalid organisation scope/)
  await assert.rejects(
    withOrganisationRead(pool, scopeA, client => client.query("SELECT 1 / 0")),
    { code: "22012" },
  )
  const after = await pool.query("SELECT pg_backend_pid() AS pid, count(*)::integer AS visible FROM crossclause.organisation")
  assert.equal(after.rows[0].visible, 0)
  assert.equal(after.rows[0].pid, initial.rows[0].pid)
  assert.equal((await readOrganisation(pool, scopeA)).id, organisationA)
})
