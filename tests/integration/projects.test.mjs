// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { Pool } from "pg"
import { withOrganisationWrite } from "../../src/server/organisations.ts"
import { createProject, listProjects, readProject, readProjectSettings, renameProject } from "../../src/server/projects.ts"

const organisationA = "20000000-0000-4000-8000-000000000001"
const organisationB = "20000000-0000-4000-8000-000000000002"
const ownerA = { actorId: "10000000-0000-4000-8000-000000000001", organisationId: organisationA }
const ownerB = { actorId: "10000000-0000-4000-8000-000000000011", organisationId: organisationB }
const readerA = { actorId: "10000000-0000-4000-8000-000000000012", organisationId: organisationA }
const readerB = { actorId: "10000000-0000-4000-8000-000000000002", organisationId: organisationB }
const shared = { id: "30000000-0000-4000-8000-000000000001", name: "Shared project" }

test("ORG-002 ORG-003 ORG-004 projects require ownership to create and a grant for non-owners to read", async t => {
  const pool = new Pool({ max: 2 })
  t.after(() => pool.end())

  const name = "Client onboarding"
  const projectA = { id: randomUUID(), name }
  const created = await Promise.all([
    createProject(pool, ownerA, projectA.id, " " + name + " "),
    createProject(pool, ownerA, projectA.id, name),
  ])
  assert.deepEqual(created, [projectA, projectA])
  assert.equal(await createProject(pool, ownerA, projectA.id, "A different name"), null)
  const projectB = { id: randomUUID(), name }
  assert.deepEqual(await createProject(pool, ownerB, projectB.id, name), projectB)

  assert.equal(await createProject(pool, readerA, randomUUID(), name), null)
  await assert.rejects(withOrganisationWrite(pool, readerA, client => client.query(`
    INSERT INTO crossclause.project (organisation_id, project_id, created_by, name)
    VALUES ($1, $2, $3, $4)
  `, [organisationA, randomUUID(), readerA.actorId, name])), { code: "42501" })
  assert.equal(await createProject(pool, { ...ownerA, organisationId: organisationB }, randomUUID(), name), null)
  assert.deepEqual(await listProjects(pool, ownerA), [projectA, shared])
  assert.deepEqual(await listProjects(pool, ownerB), [projectB])
  assert.deepEqual(await listProjects(pool, readerA), [shared])
  assert.deepEqual(await readProject(pool, readerA, shared.id), { ...shared, archivedAt: null })
  assert.equal(await readProject(pool, readerA, projectA.id), null)
  assert.deepEqual(await listProjects(pool, readerB), [])
  assert.deepEqual(await listProjects(pool, { ...ownerA, organisationId: organisationB }), [])
  assert.equal((await pool.query("SELECT FROM crossclause.project")).rowCount, 0)

  await t.test("ORG-003 project renames preserve project identity and reject stale or unapproved changes", async () => {
    const scope = { ...ownerA, projectId: projectA.id }
    const sharedScope = { ...readerA, projectId: shared.id }
    assert.deepEqual(await readProjectSettings(pool, scope), { name, version: 1, archivedAt: null })
    assert.equal(await readProjectSettings(pool, sharedScope), null)
    assert.equal(await renameProject(pool, sharedScope, 1, "Reader rename"), "unavailable")
    assert.equal(await renameProject(pool, { ...ownerB, projectId: projectA.id }, 1, "Cross-company rename"), "unavailable")
    assert.equal(await renameProject(pool, scope, 1, name), "saved")
    assert.equal((await readProjectSettings(pool, scope)).version, 1)

    const proposed = ["Supplier agreements", "Customer agreements"]
    const renames = await Promise.all(proposed.map(value => renameProject(pool, scope, 1, value)))
    assert.deepEqual([...renames].sort(), ["conflict", "saved"])
    const winner = proposed[renames.indexOf("saved")]
    assert.equal(await renameProject(pool, scope, 1, winner), "saved")
    assert.deepEqual(await readProjectSettings(pool, scope), { name: winner, version: 2, archivedAt: null })
    assert.deepEqual(await readProject(pool, ownerA, projectA.id), { id: projectA.id, name: winner, archivedAt: null })
    assert.equal(await renameProject(pool, scope, 2, name), "saved")
    assert.equal(await renameProject(pool, scope, 1, winner), "conflict")
    assert.deepEqual(await readProjectSettings(pool, scope), { name, version: 3, archivedAt: null })
  })
})
