// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { changeBackgroundTask, enqueueBackgroundTask, processBackgroundStep } from "../../../src/server/background-task.ts"
import { runChatReviewPlan } from "../../../src/server/chat-review-plan.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { startDocumentConversation } from "../../../src/server/document-conversations.ts"
import { listOrganisations, withOrganisationWrite } from "../../../src/server/organisations.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { issueProjectInvitation, registerProjectInvitee } from "../../../src/server/project-invitations.ts"
import { createProject } from "../../../src/server/projects.ts"
import { readTaskCentre } from "../../../src/server/task-centre.ts"
import { listWorkspaceNotifications, markWorkspaceNotificationsRead } from "../../../src/server/workspace-notifications.ts"

// Only this fixture process drives the workers. The web process has chat disabled.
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
const step = () => processBackgroundStep(pool, secret)
const job = async id => (await admin.query("SELECT * FROM crossclause.background_task WHERE job_id = $1", [id])).rows[0]
const claim = "SELECT * FROM crossclause.claim_background_task()"

try {
  const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const owner = { actorId, organisationId, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, owner, owner.projectId, "Background checks"))
  assert(await createContract(pool, owner, "Freight"))
  const email = "background-editor@example.test"
  const invite = await issueProjectInvitation(pool, randomUUID(), owner, { id: randomUUID(), email, role: "editor" })
  assert(await registerProjectInvitee(pool, invite.token, { name: "Editor", email, password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD }))
  const member = (await listProjectAccess(pool, owner)).find(person => person.email === email)
  const editor = { ...owner, actorId: member.id }
  const conversation = randomUUID()
  for (const actor of [owner, editor]) assert(await startDocumentConversation(pool, actor, conversation, "Review"))
  const request = { conversation, revision: 1, locale: "en-GB", role: "client", profile: "negotiator",
    goal: "Private freight checks", steps: ["integrity"] }
  const submit = (approval, input = request, actor = editor) =>
    enqueueBackgroundTask(pool, actor, secret, true, { request: input, approval })
  const change = (id, command, actor = editor) => changeBackgroundTask(pool, actor, id, command)
  const notifications = (type, priority) => listWorkspaceNotifications(pool, editor, { type, priority })
  async function queue(input = request) {
    const quote = await runChatReviewPlan(pool, editor, secret, input)
    assert.equal(quote.status, "preview")
    const result = await submit(quote.approval, input)
    assert.equal(result.status, "queued")
    assert.equal(result.id, quote.id)
    return quote
  }

  const consent = await runChatReviewPlan(pool, editor, secret, request)
  assert.equal(consent.status, "preview")
  assert.equal((await submit(consent.approval, { ...request, goal: "Different goal" })).status, "expired")
  assert.equal((await submit(consent.approval, request, owner)).status, "expired")
  assert.equal(await step(), false)
  const { id, approval } = await queue()
  const stored = await job(id)
  const centre = await readTaskCentre(pool, editor)
  assert.equal(centre.jobs[0].id, id)
  for (const value of [approval, request.goal]) {
    assert(!stored.sealed.includes(value))
    assert(!JSON.stringify(centre).includes(value))
  }
  assert.deepEqual(await readTaskCentre(pool, owner), { calls: [], turns: [] })
  assert.equal(await change(id, "cancel", owner), false)
  await withOrganisationWrite(pool, editor, async client => assert.equal((await client.query(claim)).rowCount, 0))
  const { rows: [ticket] } = await pool.query(claim)
  assert.deepEqual(Object.keys(ticket).sort(), ["lease", "payload", "position_index"])
  await withOrganisationWrite(pool, owner, client => client.query("SELECT crossclause.stop_background_ticket($1)", [ticket.lease]))
  assert.equal((await job(id)).ticket, ticket.lease)
  assert.equal(await change(id, "pause"), true)
  const foreground = lease => runChatReviewPlan(pool, editor, secret, request, { approval, index: 0 }, lease)
  assert.notEqual((await foreground({ ticket: ticket.lease, index: 0, factorConfirmed: true })).status, "completed")
  assert.equal(await step(), false)
  assert.equal(await change(id, "cancel"), true)
  assert.equal(await change(id, "resume"), false)
  assert.equal((await submit(approval)).status, "duplicate")
  assert.notEqual((await foreground()).status, "completed")
  assert.equal((await job(id)).state, "cancelled")
  assert.equal((await job(id)).sealed, null)
  assert.equal((await readTaskCentre(pool, editor)).turns.length, 0)

  const one = await queue()
  assert.equal((await submit(one.approval)).status, "duplicate")
  assert.equal((await Promise.all([step(), step()])).filter(Boolean).length, 1)
  assert.equal((await job(one.id)).state, "completed")
  assert.equal((await job(one.id)).sealed, null)
  assert.equal((await readTaskCentre(pool, editor)).turns.length, 1)
  // A cancelled continuation must leave the predecessor open for a new
  // quote, even if a stale tab tries to dispatch its old approval.
  const follow = { ...request, steps: ["scenarios"], after: (await job(one.id)).request_ids[0] }
  const abandonedFollow = await queue(follow)
  assert(await change(abandonedFollow.id, "cancel"))
  assert.notEqual((await runChatReviewPlan(pool, editor, secret, follow,
    { approval: abandonedFollow.approval, index: 0 })).status, "completed")
  assert.equal((await runChatReviewPlan(pool, editor, secret, follow)).status, "preview")
  const plan = await queue({ ...request, steps: ["integrity", "scenarios"] })
  assert(await step())
  assert(await change(plan.id, "pause"))
  assert.equal(await step(), false)
  assert.equal((await job(plan.id)).done, 1)
  assert(await change(plan.id, "resume"))
  assert(await step())
  assert.equal((await job(plan.id)).done, 2)
  assert.deepEqual((await readTaskCentre(pool, editor)).turns.map(turn => turn.plan.stepIndex), [0, 0, 1])
  assert.equal((await notifications("agent-completed", "routine")).unread, 2)
  assert.equal((await listWorkspaceNotifications(pool, owner)).unread, 0)

  const unreadable = await queue()
  assert(await processBackgroundStep(pool, randomUUID()))
  const expired = await queue()
  assert(await change(expired.id, "pause"))
  await admin.query("UPDATE crossclause.background_task SET expires_at = now() - interval '1 second' WHERE job_id = $1", [expired.id])
  const abandoned = await queue()
  await admin.query(`UPDATE crossclause.background_task SET state = 'running', ticket = gen_random_uuid(),
    claimed_at = now() - interval '4 minutes' WHERE job_id = $1`, [abandoned.id])
  assert.equal(await step(), false)
  for (const [key, reason] of [[expired.id, "expired"], [abandoned.id, "interrupted"], [unreadable.id, "interrupted"]]) {
    const row = await job(key)
    assert.deepEqual([row.state, row.reason, row.done, row.sealed], ["stopped", reason, 0, null])
    assert.equal(await change(key, "resume"), false)
  }
  assert.equal((await notifications("agent-stopped", "attention")).unread, 3)
  process.env.CROSSCLAUSE_LOCAL_CHAT = "0"
  assert.equal((await notifications()).unread, 0)
  await markWorkspaceNotificationsRead(pool, editor)
  process.env.CROSSCLAUSE_LOCAL_CHAT = "1"
  assert.equal((await notifications()).unread, 5)
  await markWorkspaceNotificationsRead(pool, editor, owner.projectId, undefined, "attention")
  assert.equal((await notifications()).unread, 2)

  const stale = await queue()
  const { draft } = await readContract(pool, owner)
  draft.clauses[draft.order[0]].content = [{ type: "paragraph", content: [{ type: "text", text: "Revised wording" }] }]
  assert.equal((await saveContract(pool, owner, { requestId: randomUUID(), base: 1, draft })).revision, 2)
  assert(await step())
  assert.equal((await job(stale.id)).reason, "stale")
  const denied = await queue({ ...request, revision: 2 })
  assert(await revokeProjectAccess(pool, owner, editor.actorId, member.grantVersion))
  assert.equal(await change(denied.id, "cancel"), false)
  assert.deepEqual(await readTaskCentre(pool, editor), { calls: [], turns: [] })
  assert.equal((await notifications()).unread, 0)
  assert(await step())
  const refused = await job(denied.id)
  assert.deepEqual([refused.state, refused.done, refused.sealed], ["stopped", 0, null])
  assert.equal((await admin.query("SELECT FROM crossclause.document_conversation_turn WHERE conversation_id = $1", [conversation])).rowCount, 3)
  const removed = await admin.query(`SELECT crossclause.purge_project_data(organisation_id, project_id, created_at) AS ok
    FROM crossclause.project WHERE (organisation_id, project_id) = ($1, $2)`, [organisationId, owner.projectId])
  assert.equal(removed.rows[0].ok, true)
  assert.equal(await job(denied.id), undefined)
  assert.equal(await job(one.id), undefined)
} finally {
  await Promise.all([pool.end(), admin.end()])
}
