// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { decideAgentSchedule, disableAgentSchedule, listAgentSchedules, previewAgentSchedule, processSchedule,
  saveAgentSchedule } from "../../../src/server/agent-schedule.ts"
import { enqueueBackgroundTask, processBackgroundStep } from "../../../src/server/background-task.ts"
import { runChatReviewPlan } from "../../../src/server/chat-review-plan.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { startDocumentConversation } from "../../../src/server/document-conversations.ts"
import { listOrganisations, withOrganisationWrite } from "../../../src/server/organisations.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { issueProjectInvitation, registerProjectInvitee } from "../../../src/server/project-invitations.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"
import { readTaskCentre } from "../../../src/server/task-centre.ts"
import { unreadAgentAlerts } from "../../../src/server/workspace-notifications.ts"

assert.equal(process.env.CROSSCLAUSE_LOCAL_CHAT, "0")
process.env.CROSSCLAUSE_LOCAL_CHAT = "1"
const fixture = new URL(process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL)
assert.equal(fixture.hostname, "127.0.0.1")
assert.equal(fixture.username, "crossclause_app")
const pool = new Pool({ connectionString: fixture.href })
fixture.username = "postgres"
fixture.password = "crossclause-synthetic-tests"
const admin = new Pool({ connectionString: fixture.href })
const secret = randomUUID()
const tick = () => processSchedule(pool, secret)
const step = () => processBackgroundStep(pool, secret)
const claim = "SELECT * FROM crossclause.claim_agent_schedule()"

try {
  const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const owner = { actorId, organisationId, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, owner, owner.projectId, "Archive"))
  assert(await createContract(pool, owner, "Cargo agreement"))
  const email = "schedule-editor@example.test"
  const invite = await issueProjectInvitation(pool, randomUUID(), owner, { id: randomUUID(), email, role: "editor" })
  assert(await registerProjectInvitee(pool, invite.token, { name: "Editor", email, password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD }))
  const member = (await listProjectAccess(pool, owner)).find(person => person.email === email)
  const editor = { ...owner, actorId: member.id }
  const conversation = randomUUID()
  for (const actor of [owner, editor]) assert(await startDocumentConversation(pool, actor, conversation, "Review"))
  const request = { conversation, revision: 1, locale: "en-GB", role: "client", profile: "negotiator",
    goal: "Private tests", steps: ["integrity", "scenarios"] }
  const settings = { quietMinutes: 5, frequency: "weekly", weekday: 1,
    time: new Date(Date.now() + 3_600_000).toISOString().slice(11, 16),
    permission: "always", runPence: 0, monthlyPence: 0, thresholdPence: 0 }
  async function edit() {
    const { draft, revision: base } = await readContract(pool, owner)
    draft.clauses[draft.order[0]].content = [{ type: "paragraph", content: [{ type: "text", text: "Save " + base }] }]
    const saved = await saveContract(pool, owner, { requestId: randomUUID(), base, draft })
    assert.equal(saved.status, "saved")
    request.revision = saved.revision
  }
  const current = async () => (await listAgentSchedules(pool, editor, secret))[0]
  async function save(version, changes = {}, consent = true) {
    const quote = await runChatReviewPlan(pool, editor, secret, request)
    return saveAgentSchedule(pool, editor, secret, true, request, quote.approval, { ...settings, ...changes }, version, consent)
  }
  for (const changes of [{ frequency: "none", quietMinutes: 0 }, { time: "24:00" }, { runPence: 1 },
    { thresholdPence: -1 }, { permission: "above", thresholdPence: 1 }, { monthlyPence: 1.5 }, { weekday: 8 }]) {
    assert.equal((await save(0, changes)).status, "invalid")
  }
  assert.equal((await save(0, {}, false)).status, "invalid")
  for (const kind of ["negotiation", "simulation", "research", "memory"]) {
    assert.equal((await saveAgentSchedule(pool, editor, secret, true, { ...request, steps: [kind] }, "",
      settings, 0, true)).status, "invalid")
  }
  const created = await Promise.all([save(0), save(0)])
  assert.deepEqual(created.map(item => item.status).sort(), ["changed", "saved"])
  const { id, version } = await current()
  const stored = async () => (await admin.query("SELECT * FROM crossclause.agent_schedule WHERE schedule_id=$1", [id])).rows[0]
  assert(!(await stored()).sealed.includes(request.goal))
  assert.equal(await tick(), false)
  assert.deepEqual(await listAgentSchedules(pool, owner, secret), [])
  const timer = () => admin.query("UPDATE crossclause.agent_schedule SET next_run = now() - interval '23 days' WHERE schedule_id=$1", [id])
  const settled = () => admin.query("UPDATE crossclause.agent_schedule SET edit_due = now() - interval '1 second' WHERE schedule_id=$1", [id])
  await edit()
  const initial = await current()
  assert(initial.editDue)
  await timer()
  await edit()
  assert((await current()).editDue > initial.editDue)
  assert.equal(await tick(), false)
  await settled()
  await withOrganisationWrite(pool, editor, async client => assert.equal((await client.query(claim)).rowCount, 0))
  const { rows: [ticket] } = await pool.query(claim)
  assert.deepEqual(Object.keys(ticket).sort(), ["lease", "payload"])
  assert.equal(await tick(), false)
  await admin.query("UPDATE crossclause.agent_schedule SET claimed_at = now() - interval '2 minutes' WHERE schedule_id=$1", [id])
  assert.equal((await Promise.all([tick(), tick(), tick()])).filter(Boolean).length, 1)
  await pool.query("SELECT crossclause.stop_schedule_ticket($1)", [ticket.lease])
  const first = await current()
  assert.equal(first.lastTrigger, "both")
  assert.equal(first.pending.revision, 3)
  assert.equal(first.pending.maxPence, 0)
  assert.equal(first.pending.reason, "permission")
  assert.equal(first.editDue, null)
  assert(Date.parse(first.nextRun) > Date.now())
  assert.equal(await unreadAgentAlerts(pool, owner), 0)
  assert.equal(await unreadAgentAlerts(pool, editor), 1)
  const preview = item => previewAgentSchedule(pool, editor, secret, id, version, item.pending.id)
  const decide = (item, token, scope = editor) => decideAgentSchedule(pool, scope, secret, id, version, item.pending.id, token)
  const before = await preview(first)
  assert.equal(before.status, "preview")
  const approval = before.quote.approval
  assert.notEqual((await enqueueBackgroundTask(pool, editor, secret, true, { request, approval })).status, "queued")
  assert.notEqual((await decide(first, approval, owner)).status, "queued")
  assert.notEqual((await disableAgentSchedule(pool, owner, id, version)).status, "disabled")
  await edit()
  assert.equal((await current()).pending, null)
  assert.equal(await unreadAgentAlerts(pool, editor), 0)
  assert.notEqual((await decide(first, approval)).status, "queued")
  await settled()
  assert(await tick())
  const second = await current()
  assert.equal(second.lastTrigger, "edit")
  assert.notEqual((await decide(second, approval)).status, "queued")
  const next = await preview(second)
  assert.equal(next.request.revision, 4)
  assert.equal((await decide(second, next.quote.approval)).status, "queued")
  assert.notEqual((await decide(second, next.quote.approval)).status, "queued")
  await timer()
  assert.equal(await tick(), false)
  assert(await step())
  assert.equal((await disableAgentSchedule(pool, editor, id, version)).status, "disabled")
  assert.equal(await step(), false)
  assert.equal((await readTaskCentre(pool, editor)).jobs[0].state, "cancelled")
  assert.equal((await readTaskCentre(pool, editor)).turns.length, 1)
  assert.equal((await readTaskCentre(pool, owner)).turns.length, 0)
  const automatic = { permission: "automatic", quietMinutes: 0 }
  assert.equal((await save(version, automatic)).status, "changed")
  assert.equal((await save((await current()).version, automatic)).status, "saved")
  await timer()
  assert(await tick())
  assert.equal((await current()).lastTrigger, "timer")
  assert(await step())
  assert(await step())
  assert.equal(await tick(), false)
  assert.equal((await readTaskCentre(pool, editor)).turns.length, 3)

  await timer()
  assert(await tick())
  assert.equal(await setProjectArchived(pool, owner, 1, true), "saved")
  assert.equal(await setProjectArchived(pool, owner, 2, false), "saved")
  assert.equal((await current()).enabled, false)
  assert.equal(await step(), false)
  assert.equal((await save((await current()).version, automatic)).status, "saved")
  await timer()
  const rotated = randomUUID()
  assert(await processSchedule(pool, rotated))
  const [lost] = await listAgentSchedules(pool, editor, rotated)
  assert.equal(lost.enabled, false)
  assert.equal(lost.request, null)
  assert.equal(lost.settings, null)
  assert.equal((await save(lost.version, automatic)).status, "saved")
  await timer()
  assert(await revokeProjectAccess(pool, owner, editor.actorId, member.grantVersion))
  assert.equal(await tick(), false)
  assert.equal((await stored()).enabled, false)
  assert.deepEqual(await listAgentSchedules(pool, editor, secret), [])
  const removed = await admin.query(`SELECT crossclause.purge_project_data(organisation_id, project_id, created_at) AS ok
    FROM crossclause.project WHERE (organisation_id, project_id) = ($1,$2)`, [organisationId, owner.projectId])
  assert.equal(removed.rows[0].ok, true)
  assert.equal(await stored(), undefined)
} finally {
  await Promise.all([pool.end(), admin.end()])
}
