// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { createContract, duplicateContractSnapshot, readContract, saveContract, saveContractInTransaction } from "../../../src/server/contracts.ts"
import { nameContractSnapshot } from "../../../src/server/contract-snapshots.ts"
import { manageCompanyExperience } from "../../../src/server/company-experience.ts"
import { createOrganisation, listOrganisations, withOrganisationRead, withOrganisationWrite } from "../../../src/server/organisations.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { issueProjectInvitation, registerProjectInvitee } from "../../../src/server/project-invitations.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const manage = (scope, command) => manageCompanyExperience(pool, scope, command)
const read = (scope, revision) => manage(scope, { action: "read", revision })
const denied = { status: "denied" }
const conflict = { status: "conflict" }

async function invite(owner, role) {
  const email = "experience-" + role + "@example.test"
  const invitation = await issueProjectInvitation(pool, randomUUID(), owner, { id: randomUUID(), role, email })
  assert(await registerProjectInvitee(pool, invitation.token, {
    email, name: "Experience " + role, password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD,
  }))
  const member = (await listProjectAccess(pool, owner)).find(person => person.email === email)
  return { ...owner, actorId: member.id, grantVersion: member.grantVersion }
}

function revision(base, text) {
  const services = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] }
  return { requestId: randomUUID(), base, draft: { order: ["services"], clauses: { services } } }
}

async function checks(scope, number) {
  const report = await read(scope, number)
  assert.equal(report.status, "ready")
  assert.equal(report.revision, number)
  return report.findings.map(item => [item.rule.version, item.status, item.missing])
}

try {
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const owner = { actorId, organisationId, projectId: randomUUID(), contractId: randomUUID() }
  const otherProject = { ...owner, projectId: randomUUID() }
  const otherOrg = { ...owner, organisationId: randomUUID() }
  assert(await createOrganisation(pool, otherOrg, "Separate company"))
  for (const scope of [owner, otherProject, otherOrg]) assert(await createProject(pool, scope, scope.projectId, "Design project"))
  assert(await createContract(pool, owner, "Original agreement"))
  const editor = await invite(owner, "editor")
  const reader = await invite(owner, "reader")
  const spec = { topic: "rework", safeguards: ["charge", "approval"], scope: "all" }
  const id = randomUUID()
  const proposal = { action: "propose", id, version: 0, spec }
  const activate = { action: "activate", id, version: 1, spec }
  assert.deepEqual(await manage(reader, proposal), denied)
  assert.deepEqual(await manage(editor, { ...proposal, note: "Private details" }), { status: "invalid" })
  const proposed = await manage(editor, proposal)
  assert.equal(proposed.owner, false)
  assert.deepEqual(proposed.rules, [{ ...spec, id, version: 1, state: "proposed" }])
  assert.deepEqual(await manage(editor, activate), denied)
  assert.deepEqual(await manage(editor, { action: "withdraw", id, version: 1 }), denied)
  assert.deepEqual(await read(reader, 1), denied)
  assert.equal((await saveContract(pool, editor, revision(1, "Extra work is included in the fee."))).revision, 2)
  assert.deepEqual(await checks(owner, 2), [])

  // Two owners' tabs must never silently overwrite the same policy.
  const attempts = await Promise.all([manage(owner, activate), manage(owner, activate)])
  assert.deepEqual(attempts.map(item => item.status).sort(), ["conflict", "ready"])
  assert.deepEqual(await checks(editor, 2), [])
  assert.deepEqual(await manage(owner, activate), conflict)
  const update = revision(2, "Extra work requires written approval.")
  await assert.rejects(withOrganisationWrite(pool, editor, async client => {
    assert.equal((await saveContractInTransaction(client, editor, update)).revision, 3)
    const stored = await client.query("SELECT FROM crossclause.contract_experience_check WHERE revision = 3")
    assert.equal(stored.rowCount, 1)
    throw Error("Simulated interruption")
  }), /Simulated interruption/)
  assert.equal((await readContract(pool, owner)).revision, 2)
  assert.deepEqual(await read(editor, 3), denied)
  for (let i = 0; i < 2; i++) assert.equal((await saveContract(pool, editor, update)).revision, 3)
  assert.deepEqual(await checks(editor, 3), [[2, "missing", ["charge"]]])
  assert.deepEqual(await manage(editor, { action: "pause", id, version: 2 }), denied)
  for (const scope of [otherProject, otherOrg]) {
    // Identical project or contract identifiers must not join one organisation's results to another.
    for (let i = 0; i < 2; i++) assert(await createContract(pool, scope, "Another agreement", { id: "msa", version: 1 }))
    assert.deepEqual(await read({ ...scope, actorId: editor.actorId }, 1), denied)
  }
  assert.deepEqual(await checks(otherProject, 1), [[2, "missing", spec.safeguards]])
  assert.deepEqual((await read(otherOrg, 1)).rules, [])
  assert.deepEqual(await checks(otherOrg, 1), [])
  const snapshotId = randomUUID(), copyId = randomUUID()
  assert(await nameContractSnapshot(pool, owner, { id: snapshotId, revision: 3, name: "Draft" }))
  assert(await duplicateContractSnapshot(pool, owner, {
    snapshotId, copyId, title: "Copy", destinationProjectId: otherProject.projectId,
  }))
  assert.deepEqual(await checks({ ...otherProject, contractId: copyId }, 1), [[2, "missing", ["charge"]]])

  // Direct queries as the application role also enforce both boundaries.
  for (const [scope, expected] of [[editor, 1], [owner, 3], [otherOrg, 0], [reader, 0]]) {
    const count = await withOrganisationRead(pool, scope, async client =>
      (await client.query("SELECT count(*)::int AS total FROM crossclause.contract_experience_check")).rows[0].total)
    assert.equal(count, expected)
  }
  await assert.rejects(withOrganisationWrite(pool, editor, client => client.query(`
    INSERT INTO crossclause.company_experience_rule (organisation_id, rule_id, version, state, topic, safeguards, scope)
    VALUES ($1,$2,1,'active','rework',ARRAY['charge'],'all')`, [organisationId, randomUUID()])), { code: "42501" })

  assert.equal((await manage(owner, { action: "pause", id, version: 2 })).rules[0].state, "paused")
  assert.equal((await saveContract(pool, editor, revision(3, "Revisions are free of charge."))).revision, 4)
  assert.deepEqual(await checks(owner, 4), [])
  assert.equal((await manage(owner, { ...activate, version: 3, spec: { ...spec, scope: "relevant" } })).rules[0].version, 4)
  assert.equal((await saveContract(pool, editor, revision(4, "Delivery in May."))).revision, 5)
  assert.deepEqual(await checks(owner, 5), [[4, "outside", []]])
  assert.equal((await saveContract(pool, editor, revision(5, "Revisions are free of charge."))).revision, 6)
  assert.deepEqual(await checks(owner, 6), [[4, "conflict", spec.safeguards]])
  assert.equal((await manage(owner, { action: "withdraw", id, version: 4 })).rules[0].state, "withdrawn")
  assert.deepEqual(await manage(owner, { ...activate, version: 5 }), conflict)
  assert.equal((await saveContract(pool, editor, revision(6, "Extra work requires prior written approval."))).revision, 7)
  assert.deepEqual(await checks(owner, 7), [])
  assert.deepEqual(await checks(editor, 3), [[2, "missing", ["charge"]]])
  assert.equal((await readContract(pool, owner)).revision, 7)

  assert.equal(await setProjectArchived(pool, owner, 1, true), "saved")
  assert.deepEqual(await read(owner, 3), denied)
  assert.equal(await setProjectArchived(pool, owner, 2, false), "saved")
  assert(await revokeProjectAccess(pool, owner, editor.actorId, editor.grantVersion))
  assert.deepEqual(await read(editor, 3), denied)
  assert.deepEqual(await checks(owner, 3), [[2, "missing", ["charge"]]])

  // The limit covers pending proposals too. Withdrawal frees exactly one place.
  for (let i = 0; i < 32; i++) {
    const rule = await manage(otherOrg, { ...proposal, id: randomUUID() })
    assert.equal(rule.rules.length, i + 1)
  }
  const full = await read(otherOrg, 1)
  assert.deepEqual(await manage(otherOrg, proposal), conflict)
  assert.equal((await manage(otherOrg, { action: "withdraw", id: full.rules[0].id, version: 1 })).status, "ready")
  assert.equal((await manage(otherOrg, proposal)).status, "ready")
  assert.equal((await read(owner, 3)).rules.length, 1)
} finally {
  await pool.end()
}
