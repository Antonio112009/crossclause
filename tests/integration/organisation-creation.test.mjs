// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { Pool } from "pg"
import { createOrganisation, listOrganisations } from "../../src/server/organisations.ts"

test("ORG-001 one account can add a separate organisation and retry safely", async t => {
  const pool = new Pool({ max: 2 })
  t.after(() => pool.end())
  const ownerId = "10000000-0000-4000-8000-000000000011"
  const existingOrganisation = "20000000-0000-4000-8000-000000000002"
  const organisationId = randomUUID()
  const name = "Another company"
  const scope = { actorId: ownerId, organisationId }
  const created = { id: organisationId, name, isolated: true, role: "owner" }

  assert.equal(await createOrganisation(pool, { ...scope, actorId: randomUUID() }, name), null)
  assert.deepEqual(await Promise.all([
    createOrganisation(pool, scope, name),
    createOrganisation(pool, scope, name),
  ]), [created, created])
  assert.equal(await createOrganisation(pool, scope, "A different name"), null)
  const readerId = "10000000-0000-4000-8000-000000000012"
  assert.equal(await createOrganisation(pool, { ...scope, actorId: readerId }, name), null)
  assert.deepEqual(new Set((await listOrganisations(pool, ownerId)).map(row => row.id)), new Set([existingOrganisation, organisationId]))
  assert(!(await listOrganisations(pool, readerId)).some(row => row.id === organisationId))
})
