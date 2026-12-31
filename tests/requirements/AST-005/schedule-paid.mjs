// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mock } from "node:test"
import { Pool } from "pg"
import { modelFor } from "../../../src/lib/model-chat.ts"
import {
  decideAgentSchedule, disableAgentSchedule, listAgentSchedules, previewAgentSchedule, processSchedule, saveAgentSchedule,
} from "../../../src/server/agent-schedule.ts"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { processBackgroundStep } from "../../../src/server/background-task.ts"
import { runChatReviewPlan } from "../../../src/server/chat-review-plan.ts"
import { createContract, saveContract } from "../../../src/server/contracts.ts"
import { startDocumentConversation } from "../../../src/server/document-conversations.ts"
import { listOrganisations } from "../../../src/server/organisations.ts"
import { createProject } from "../../../src/server/projects.ts"
import {
  listWorkspaceNotifications, markWorkspaceNotificationsRead, unreadAgentAlerts,
} from "../../../src/server/workspace-notifications.ts"

// Drive the two workers independently. Only this process has chat enabled,
// and its transport cannot send the synthetic agreement to any provider.
assert.equal(process.env.CROSSCLAUSE_LOCAL_CHAT, "0")
assert.equal(process.env.CROSSCLAUSE_OPENAI_API_KEY, "synthetic-schedule-key")
process.env.CROSSCLAUSE_LOCAL_CHAT = "1"
const fixture = new URL(process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL)
assert.equal(fixture.hostname, "127.0.0.1")
assert.equal(fixture.username, "crossclause_app")
const pool = new Pool({ connectionString: fixture.href })
fixture.username = "postgres"
fixture.password = "crossclause-synthetic-tests"
const admin = new Pool({ connectionString: fixture.href })
const secret = randomUUID()
const sent = []
let lostResponse = false
const transport = mock.method(globalThis, "fetch", async (url, options) => {
  const body = JSON.parse(options.body)
  sent.push({ url, body })
  if (lostResponse) return new Response(null, { status: 503 })
  const text = JSON.stringify({ summary: "No supported findings.", findings: [] })
  return Response.json({
    model: body.model, status: "completed", usage: { input_tokens: 75, output_tokens: 20 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text }] }],
  })
})

try {
  const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const scope = { actorId, organisationId, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Scheduled checks"))
  assert(await createContract(pool, scope, "Freight"))
  const paragraph = text => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] })
  assert.equal((await saveContract(pool, scope, {
    base: 1, requestId: randomUUID(), draft: { order: ["services", "payment"], clauses: {
      services: paragraph("Deliver the goods on approval."), payment: paragraph("Pay within 30 days of delivery."),
    } },
  })).status, "saved")
  const conversation = randomUUID()
  assert(await startDocumentConversation(pool, scope, conversation, "Private checks"))
  const policy = { enabled: true, provider: "openai", purposes: ["review"], projectIds: [scope.projectId],
    fields: ["question", "document"], maxBytes: 16_384, retentionDays: 30, monthlyPence: 1000, runPence: 500 }
  assert(await saveAiPolicy(pool, scope, 0, policy))
  const request = { conversation, revision: 2, locale: "en-GB", role: "client", profile: "negotiator",
    goal: "Review the delivery terms", steps: ["review"], route: modelFor("review"), depth: "low" }
  const settings = { quietMinutes: 0, frequency: "daily", time: new Date(Date.now() + 3_600_000).toISOString().slice(11, 16),
    weekday: 1, permission: "automatic", thresholdPence: 0, runPence: 500, monthlyPence: 1000 }
  const step = () => processBackgroundStep(pool, secret)
  const rule = async () => (await listAgentSchedules(pool, scope, secret))[0]
  const decide = (item, approval) =>
    decideAgentSchedule(pool, scope, secret, item.id, item.version, item.pending.id, approval)
  async function save(changes, plan = request) {
    const earlier = await rule()
    const quote = await runChatReviewPlan(pool, scope, secret, plan)
    assert.equal(quote.status, "preview")
    const result = await saveAgentSchedule(pool, scope, secret, true, plan, quote.approval,
      { ...settings, ...changes }, earlier?.version ?? 0, true)
    assert.equal(result.status, "saved")
    const item = await rule()
    assert.equal(item.id, result.id)
    assert.equal(item.pending, null)
    if (earlier) {
      assert.equal(item.id, earlier.id)
      assert(item.version > earlier.version)
    }
    return item
  }
  async function due(item) {
    assert.equal((await admin.query(`
      UPDATE crossclause.agent_schedule SET next_run = clock_timestamp() - interval '1 second'
      WHERE schedule_id = $1 AND pending_id IS NULL
    `, [item.id])).rowCount, 1)
    const count = sent.length
    assert(await processSchedule(pool, secret))
    assert.equal(sent.length, count)
    return rule()
  }
  async function costs(spent, held = 0) {
    const item = await rule()
    assert.deepEqual([item.spentPence, item.heldPence], [spent, held])
    const ledger = await readAiPolicy(pool, scope)
    assert.deepEqual([ledger.spentPence, ledger.reservedPence], [spent, held])
  }

  // Approval applies to one due occurrence. Even a valid fresh preview is
  // inert until a decision is made, and concurrent decisions cannot double bill.
  const first = await due(await save({ permission: "always" }))
  assert.equal(first.pending.reason, "permission")
  const preview = await previewAgentSchedule(pool, scope, secret, first.id, first.version, first.pending.id)
  assert.equal(preview.status, "preview")
  const { maxPence, approval, quotes } = preview.quote
  assert(maxPence > 1)
  assert.equal(first.pending.maxPence, maxPence)
  assert.equal(await step(), false)
  await costs(0)
  const decisions = await Promise.all([decide(first, approval), decide(first, approval)])
  assert.equal(decisions.filter(result => result.status === "queued").length, 1)
  assert.equal(sent.length, 0)
  assert(await step())
  assert.equal(await step(), false)
  assert.equal(sent.length, 1)
  assert.equal(sent[0].body.input, quotes[0].call.input)
  assert.equal(sent[0].body.instructions, quotes[0].call.instructions)
  assert.equal(sent[0].body.reasoning.effort, "low")
  await costs(1)

  // A zero threshold requires a decision. Equality at the threshold, run
  // cap and remaining monthly allowance permits unattended work.
  const threshold = await due(await save({ permission: "above", thresholdPence: 0 }))
  assert.equal(threshold.pending.reason, "threshold")
  assert.equal(await step(), false)
  const stale = await previewAgentSchedule(pool, scope, secret, threshold.id, threshold.version, threshold.pending.id)
  assert.equal(stale.status, "preview")
  const exact = await save({ permission: "above", thresholdPence: maxPence, runPence: maxPence, monthlyPence: maxPence + 1 })
  assert.notEqual((await decide(threshold, stale.quote.approval)).status, "queued")
  await costs(1)
  assert.equal((await due(exact)).outcome, "queued")
  assert(await step())
  assert.equal(sent.length, 2)
  await costs(2)
  const limited = await due(await rule())
  assert.equal(limited.pending.reason, "budget")
  assert.equal(await unreadAgentAlerts(pool, scope), 1)
  const filter = { type: "schedule-blocked", priority: "attention" }
  const blocked = await listWorkspaceNotifications(pool, scope, filter)
  assert.equal(blocked.unread, 1)
  assert.equal(blocked.notifications[0].schedule.reason, "budget")
  await markWorkspaceNotificationsRead(pool, scope, scope.projectId, "schedule-approval", filter.priority)
  assert.equal(await unreadAgentAlerts(pool, scope), 1)
  await markWorkspaceNotificationsRead(pool, scope, scope.projectId, filter.type, filter.priority)
  assert.equal(await unreadAgentAlerts(pool, scope), 0)
  assert.equal((await rule()).pending.id, limited.pending.id)
  const oneOff = await runChatReviewPlan(pool, scope, secret, request)
  assert.equal(oneOff.status, "preview")
  assert.notEqual((await decide(limited, oneOff.approval)).status, "queued")
  assert.equal(await step(), false)
  const perRun = await due(await save({ permission: "always", runPence: maxPence - 1 }))
  assert.equal(perRun.pending.reason, "budget")
  assert.equal(await step(), false)
  await costs(2)

  // Re-pricing or changing the destination credential invalidates a standing
  // grant even where the newly quoted run would fit within both hard caps.
  for (const [name, replacement] of [
    ["CROSSCLAUSE_OPENAI_API_KEY", "synthetic-replacement-key"], ["CROSSCLAUSE_OPENAI_PENCE_PER_USD", "101"],
  ]) {
    const item = await save({})
    const previous = process.env[name]
    process.env[name] = replacement
    try {
      assert.equal((await due(item)).pending.reason, "changed")
      assert.equal(await step(), false)
    } finally {
      process.env[name] = previous
    }
  }
  const priorPolicy = await save({})
  assert(await saveAiPolicy(pool, scope, 1, { ...policy, runPence: 499 }))
  assert.equal((await due(priorPolicy)).pending.reason, "changed")
  assert.equal(await step(), false)
  assert.equal(sent.length, 2)

  // Replacing a two-step rule after the first charge cancels the old
  // continuation. Its settled charge remains part of the monthly total.
  const pair = await due(await save({}, { ...request, steps: ["review", "attack"] }))
  assert.equal(pair.outcome, "queued")
  assert(await step())
  await costs(3)
  const single = await save({})
  assert.equal(await step(), false)
  const { rows: [job] } = await admin.query("SELECT state, done FROM crossclause.background_task WHERE job_id = $1", [pair.lastJob])
  assert.deepEqual(job, { state: "cancelled", done: 1 })
  assert.equal(sent.length, 3)
  await costs(3)

  // A lost reply leaves the full amount reserved. Neither a replacement
  // rule nor a new occurrence can reclaim it or repeat the uncertain call.
  lostResponse = true
  assert.equal((await due(single)).outcome, "queued")
  assert(await step())
  lostResponse = false
  assert.equal(await step(), false)
  await costs(3, maxPence)
  const restricted = await save({ runPence: maxPence, monthlyPence: 3 + 2 * maxPence - 1 })
  assert.equal((await due(restricted)).pending.reason, "budget")
  assert.equal(await step(), false)
  await costs(3, maxPence)
  const current = await rule()
  assert.equal((await disableAgentSchedule(pool, scope, current.id, current.version)).status, "disabled")
  assert.equal(sent.length, 4)
  assert.equal(transport.mock.callCount(), sent.length)
  for (const { url, body } of sent) {
    assert.equal(url, "https://api.openai.com/v1/responses")
    assert.equal(body.model, request.route)
    assert.equal(body.store, false)
    assert.deepEqual(body.tools, [])
    assert(!Object.hasOwn(JSON.parse(body.input), "previous"))
  }
} finally {
  transport.mock.restore()
  await Promise.all([pool.end(), admin.end()])
}
