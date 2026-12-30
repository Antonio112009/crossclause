// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { createContract, saveContract } from "../../../src/server/contracts.ts"
import { createOrganisation, listOrganisations } from "../../../src/server/organisations.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { issueProjectInvitation, registerProjectInvitee } from "../../../src/server/project-invitations.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"
import { readScenarioBasis } from "../../../src/server/scenario-basis.ts"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const basis = (scope, baseline = 2, revision = 3) => readScenarioBasis(pool, scope, baseline, revision)
const denied = { status: "denied" }

async function invite(owner, role) {
  const email = "scenario-" + role + "@example.test"
  const invitation = await issueProjectInvitation(pool, randomUUID(), owner, { id: randomUUID(), role, email })
  assert(await registerProjectInvitee(pool, invitation.token, {
    email, name: "Scenario " + role, password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD,
  }))
  const member = (await listProjectAccess(pool, owner)).find(person => person.email === email)
  return { ...owner, actorId: member.id, grantVersion: member.grantVersion }
}

async function save(scope, base, text) {
  const payment = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] }
  const draft = { order: ["payment"], clauses: { payment } }
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base, draft })).revision, base + 1)
  return { status: "ready", draft }
}

try {
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const owner = { actorId, organisationId, projectId: randomUUID(), contractId: randomUUID() }
  const otherProject = { ...owner, projectId: randomUUID() }
  const otherOrg = { ...owner, organisationId: randomUUID() }
  assert(await createOrganisation(pool, otherOrg, "Other design studio"))
  // Repeat the contract ID in both inaccessible scopes to catch incomplete joins.
  for (const scope of [owner, otherProject, otherOrg]) {
    assert(await createProject(pool, scope, scope.projectId, "Design project"))
    assert(await createContract(pool, scope, "Design agreement"))
  }
  const other = await save(otherProject, 1, "Other project terms.")
  const separate = await save(otherOrg, 1, "Other organisation terms.")
  const earlier = await save(owner, 1, "The Client must not use the work before payment.")
  const current = await save(owner, 2, "The Client may use the work before payment.")
  const editor = await invite(owner, "editor")
  const reader = await invite(owner, "reader")

  // The complete reply is deliberately limited to status and the requested wording.
  assert.deepEqual(await basis(otherProject, 2, 2), other)
  assert.deepEqual(await basis(otherOrg, 2, 2), separate)
  for (const scope of [owner, editor]) {
    assert.deepEqual(await basis(scope), earlier)
    assert.deepEqual(await basis(scope, 3), current)
    assert.deepEqual(await basis(scope, 2, 2), { status: "unavailable" })
    assert.deepEqual(await basis(scope, 2, 4), { status: "unavailable" })
  }
  for (const scope of [reader, { ...editor, actorId: randomUUID() }, { ...editor, contractId: randomUUID() },
    { ...editor, projectId: otherProject.projectId }, { ...editor, organisationId: otherOrg.organisationId }]) {
    assert.deepEqual(await basis(scope), denied)
  }
  for (const [baseline, head] of [[0, 3], [2.5, 3], [3, 2], [4, 4], [2, 2147483648]]) {
    assert.deepEqual(await basis(editor, baseline, head), denied)
  }

  assert.equal(await setProjectArchived(pool, owner, 1, true), "saved")
  for (const scope of [owner, editor]) assert.deepEqual(await basis(scope), denied)
  assert.equal(await setProjectArchived(pool, owner, 2, false), "saved")
  assert.deepEqual(await basis(editor), earlier)
  assert(await revokeProjectAccess(pool, owner, editor.actorId, editor.grantVersion))
  assert.deepEqual(await basis(editor), denied)
  assert.deepEqual(await basis(owner), earlier)
} finally {
  await pool.end()
}
