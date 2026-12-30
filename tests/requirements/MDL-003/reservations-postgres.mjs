// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mock } from "node:test"
import { Pool } from "pg"
import { disabledAiPolicy } from "../../../src/lib/ai-policy.ts"
import { readAiPolicy, readProjectAiPolicy, reserveAiRun, saveAiPolicy, settleAiRun } from "../../../src/server/ai-policy.ts"
import { createOrganisation, listOrganisations, withOrganisationRead } from "../../../src/server/organisations.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { issueProjectInvitation, registerProjectInvitee } from "../../../src/server/project-invitations.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID

async function project(organisation, name) {
  const projectId = randomUUID()
  assert(await createProject(pool, organisation, projectId, name))
  return { ...organisation, projectId }
}

async function invite(scope, role) {
  const email = role + "@example.test"
  const invite = await issueProjectInvitation(pool, randomUUID(), scope, { id: randomUUID(), email, role })
  assert(await registerProjectInvitee(pool, invite.token, {
    name: "Project " + role, email, password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD,
  }))
  const person = (await listProjectAccess(pool, scope)).find(member => member.email === email)
  assert.equal(person.role, role)
  return { ...scope, actorId: person.id, grantVersion: person.grantVersion }
}

try {
  const [organisation] = await listOrganisations(pool, actorId)
  const owner = { actorId, organisationId: organisation.id }
  const other = { actorId, organisationId: randomUUID() }
  assert(await createOrganisation(pool, other, "Separate company"))
  const first = await project(owner, "Supply")
  const second = await project(owner, "Support")
  const unlisted = await project(owner, "Private")
  const foreign = await project(other, "Separate company project")
  const editor = await invite(first, "editor")
  const reader = await invite(first, "reader")
  const off = disabledAiPolicy()
  const grant = {
    enabled: true, provider: "openai", purposes: ["chat"], fields: ["question", "clause"],
    projectIds: [first.projectId, second.projectId].sort(), maxBytes: 2048, retentionDays: 30,
    monthlyPence: 100, runPence: 60,
  }
  const request = (changes = {}) => ({
    id: randomUUID(), version: 1, provider: grant.provider, purpose: "chat", fields: ["question", "clause"],
    bytes: 2048, retentionDays: 30, maxPence: 60, ...changes,
  })
  const reserve = (scope, input) => reserveAiRun(pool, scope, input)
  const balance = async (reserved, spent) => {
    const state = await readAiPolicy(pool, owner)
    assert.deepEqual([state.reservedPence, state.spentPence], [reserved, spent])
  }
  const outbound = mock.method(globalThis, "fetch", () => assert.fail("A permission or reservation sent a request"))
  const initial = { version: 0, policy: off, reservedPence: 0, spentPence: 0, history: [] }
  assert.deepEqual(await readAiPolicy(pool, owner), initial)
  assert.equal(await readProjectAiPolicy(pool, first), null)
  assert.equal(await reserve(first, request({ version: 0, maxPence: 0 })), "denied")
  assert.equal(await saveAiPolicy(pool, editor, 0, { ...grant, projectIds: [first.projectId] }), false)
  assert.equal(await saveAiPolicy(pool, owner, 0, { ...grant, projectIds: [first.projectId, foreign.projectId] }), false)
  assert.deepEqual(await readAiPolicy(pool, owner), initial)
  assert(await saveAiPolicy(pool, owner, 0, grant))
  assert.equal(await saveAiPolicy(pool, owner, 0, off), false)
  assert.deepEqual((await readAiPolicy(pool, owner)).policy, grant)
  assert.equal(await readAiPolicy(pool, editor), null)
  assert.deepEqual(await readProjectAiPolicy(pool, editor), { version: 1, policy: { ...grant, projectIds: [first.projectId] } })
  for (const scope of [reader, unlisted, foreign, { ...second, actorId: editor.actorId }]) {
    assert.equal(await readProjectAiPolicy(pool, scope), null)
    assert.equal(await reserve(scope, request()), "denied")
  }
  for (const change of [
    { provider: "ollama" }, { purpose: "review" }, { fields: ["question", "document"] },
    { fields: ["question", "notes"] }, { bytes: 2049 }, { retentionDays: 31 }, { retentionDays: null }, { maxPence: null },
  ]) {
    assert.equal(await reserve(first, request(change)), "denied", JSON.stringify(change))
  }
  assert.equal(await reserve(first, request({ maxPence: 61 })), "budget")
  await balance(0, 0)

  // Two workers try to dispatch one run. Only its author can settle it.
  const run = request()
  assert.deepEqual((await Promise.all([reserve(editor, run), reserve(editor, run)])).sort(), ["duplicate", "reserved"])
  assert.equal(await settleAiRun(pool, first, run.id, 10), false)
  assert.equal(await settleAiRun(pool, editor, run.id, 61), false)
  await balance(60, 0)
  const visible = scope => withOrganisationRead(pool, scope, async client => (await client.query(`
    SELECT EXISTS (SELECT FROM crossclause.ai_policy_version) AS permissions,
      EXISTS (SELECT FROM crossclause.ai_budget_reservation) AS reservations
  `)).rows[0])
  assert.deepEqual(await visible(owner), { permissions: true, reservations: true })
  for (const scope of [editor, reader, other]) {
    assert.deepEqual(await visible(scope), { permissions: false, reservations: false })
  }
  assert(await settleAiRun(pool, editor, run.id, 10))
  assert(await settleAiRun(pool, editor, run.id, 10))
  assert.equal(await settleAiRun(pool, editor, run.id, 9), false)
  assert.equal(await reserve(editor, run), "duplicate")
  await balance(0, 10)
  assert(await revokeProjectAccess(pool, first, editor.actorId, editor.grantVersion))
  assert.equal(await reserve(editor, run), "denied")
  assert.equal(await reserve(editor, request()), "denied")

  // Each project can afford its call on its own, but together they would exceed the monthly limit.
  const projects = [first, second]
  const calls = projects.map(() => request())
  const outcomes = await Promise.all(projects.map((scope, index) => reserve(scope, calls[index])))
  const accepted = outcomes.indexOf("reserved")
  assert.deepEqual([...outcomes].sort(), ["budget", "reserved"])
  assert.equal(await settleAiRun(pool, projects[1 - accepted], calls[accepted].id, 0), false)
  await balance(60, 10)
  const reduced = { ...grant, monthlyPence: 80 }
  assert(await saveAiPolicy(pool, owner, 1, reduced))
  assert.equal(await reserve(first, request({ maxPence: 1 })), "denied")
  assert.equal(await reserve(first, request({ version: 2, maxPence: 11 })), "budget")
  const last = request({ version: 2, maxPence: 10 })
  assert.equal(await reserve(first, last), "reserved")
  await balance(70, 10)
  assert.equal(await reserve(second, request({ version: 2, maxPence: 1 })), "budget")
  assert.equal(await reserve(second, request({ version: 2, maxPence: 0 })), "reserved")
  assert(await settleAiRun(pool, projects[accepted], calls[accepted].id, 0))
  await balance(10, 10)

  assert(await saveAiPolicy(pool, owner, 2, { ...grant, monthlyPence: 0, runPence: 0 }))
  assert.equal(await reserve(first, request({ version: 3, maxPence: 0 })), "reserved")
  assert.equal(await reserve(first, request({ version: 3, maxPence: null })), "denied")
  assert.equal(await reserve(first, request({ version: 3, maxPence: 1 })), "budget")
  assert.equal(await setProjectArchived(pool, second, 1, true), "saved")
  assert.equal(await readProjectAiPolicy(pool, second), null)
  assert.equal(await reserve(second, request({ version: 3, maxPence: 0 })), "denied")
  assert.equal(await saveAiPolicy(pool, owner, 3, grant), false)
  assert(await saveAiPolicy(pool, owner, 3, off))
  assert.equal(await readProjectAiPolicy(pool, first), null)
  assert.equal(await reserve(first, last), "denied")
  assert.equal(await reserve(first, request({ version: 4, maxPence: 0 })), "denied")
  await balance(10, 10)
  assert(await settleAiRun(pool, first, last.id, 7))
  await balance(0, 17)
  const state = await readAiPolicy(pool, owner)
  assert.equal(state.version, 4)
  assert.deepEqual(state.policy, off)
  assert.deepEqual(state.history.map(item => [item.version, item.enabled]), [[4, false], [3, true], [2, true], [1, true]])
  assert(state.history.every(item => item.actorId === actorId && Number.isFinite(item.recordedAt.getTime())))
  assert.deepEqual(await readAiPolicy(pool, other), initial)
  for (const table of ["ai_policy_version", "ai_budget_reservation"]) {
    await assert.rejects(pool.query(`UPDATE crossclause.${table} SET organisation_id = organisation_id WHERE false`), { code: "42501" })
    await assert.rejects(pool.query(`DELETE FROM crossclause.${table} WHERE false`), { code: "42501" })
  }
  assert.equal(outbound.mock.callCount(), 0)
} finally {
  mock.restoreAll()
  await pool.end()
}
