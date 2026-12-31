// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mock } from "node:test"
import { Pool } from "pg"
import { disabledAiPolicy } from "../../../src/lib/ai-policy.ts"
import { modelFor } from "../../../src/lib/model-chat.ts"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { runChatReviewPlan } from "../../../src/server/chat-review-plan.ts"
import { createContract, saveContract } from "../../../src/server/contracts.ts"
import { answerDocumentConversation, openDocumentConversations, startDocumentConversation } from "../../../src/server/document-conversations.ts"
import { listOrganisations, withOrganisationRead } from "../../../src/server/organisations.ts"
import { createProject } from "../../../src/server/projects.ts"
import { runReviewPlanner } from "../../../src/server/review-planner.ts"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const sent = []
let invalid = false
let duringCall
const transport = mock.method(globalThis, "fetch", async (url, options) => {
  const body = JSON.parse(options.body)
  sent.push(body)
  if (duringCall) await duringCall()
  const text = JSON.stringify(invalid ? { execute: "apply" } : { summary: "No supported findings.", findings: [] })
  return Response.json({
    model: body.model, status: "completed", usage: { input_tokens: 75, output_tokens: 20 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text }] }],
  })
})
try {
  const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
  const [organisation] = await listOrganisations(pool, actorId)
  const scope = { actorId, organisationId: organisation.id, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Plan review"))
  assert(await createContract(pool, scope, "Service plan"))
  const paragraph = text => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] })
  const save = (base, days) => saveContract(pool, scope, {
    base, requestId: randomUUID(), draft: { order: ["services", "payment"], clauses: {
      services: paragraph("Deliver the work on approval."), payment: paragraph("Pay within " + days + " days of approval."),
    } },
  })
  assert.equal((await save(1, 15)).status, "saved")
  const conversation = randomUUID()
  const other = randomUUID()
  assert(await startDocumentConversation(pool, scope, conversation, "My checks"))
  assert(await startDocumentConversation(pool, scope, other, "Other checks"))
  const request = { conversation, revision: 2, locale: "en-GB", role: "client", profile: "negotiator",
    goal: "Check consistency and challenge payment", steps: ["integrity", "scenarios", "review", "attack"] }
  const run = (plan, dispatch, target = scope) => runChatReviewPlan(pool, target, "fixture-signing-key", plan, dispatch)
  const execute = (plan, quote, index) => run(plan, { approval: quote.approval, index })
  const local = { ...request, steps: ["integrity", "scenarios"] }
  const free = await run(local)
  assert.equal(free.status, "preview")
  assert.equal(free.maxPence, 0)
  assert.equal((await run(request)).status, "denied")
  assert.equal((await execute(local, free, 1)).status, "order")
  assert.equal((await execute(local, free, 0)).status, "completed")
  assert.equal((await execute(local, free, 0)).status, "duplicate")
  assert.equal((await execute(local, free, 1)).status, "completed")
  assert.equal((await run({ ...request, steps: ["review", "review"] })).status, "invalid")
  assert.equal((await run({ ...request, steps: ["apply"] })).status, "invalid")
  assert.equal((await run({ ...request, conversation: randomUUID() })).status, "denied")
  const policy = { enabled: true, provider: "openai", purposes: ["review"], projectIds: [scope.projectId],
    fields: ["question", "document"], maxBytes: 16384, retentionDays: 30, monthlyPence: 1000, runPence: 500 }
  assert(await saveAiPolicy(pool, scope, 0, policy))
  const preview = await run(request)
  assert.equal(preview.status, "preview")
  assert.equal(preview.runPence, policy.runPence)
  assert.equal(preview.quotes[2].call.retentionDays, 30)
  assert.equal(preview.maxPence, preview.quotes.reduce((sum, step) => sum + step.maxPence, 0))
  assert(preview.maxPence > 0)
  assert(!JSON.stringify(preview.quotes).includes('"approval":'))
  assert(!JSON.stringify(preview).includes("synthetic-plan-server-key"))
  assert.equal(JSON.parse(preview.quotes[2].call.input).protectedParty, "Client")
  assert.deepEqual(JSON.parse(preview.quotes[3].call.input).attack,
    { protectedParty: "Client", opponent: "Supplier", profile: "negotiator" })
  assert.equal((await execute(request, preview, 2)).status, "order")
  for (const changes of [{ role: "supplier" }, { conversation: other }, { locale: "ru" }, { goal: "Something else" },
    { profile: "future" }, { steps: request.steps.toReversed() }, { depth: "low" }]) {
    assert.equal((await execute({ ...request, ...changes }, preview, 0)).status, "expired")
  }
  assert.equal((await run(request, { approval: preview.approval + "a", index: 0 })).status, "expired")
  assert.equal((await run(request, { approval: preview.approval, index: 0 }, { ...scope, actorId: randomUUID() })).status, "denied")
  const expiry = Date.parse(preview.expires)
  const clock = mock.method(Date, "now", () => expiry)
  try {
    assert.equal((await execute(request, preview, 0)).status, "expired")
  } finally {
    clock.mock.restore()
  }
  assert.equal(sent.length, 0)
  // Each would fit in isolation but the jointly approved maximum would not.
  const ceiling = Math.max(...preview.quotes.map(quote => quote.maxPence))
  assert(ceiling < preview.maxPence)
  assert(await saveAiPolicy(pool, scope, 1, { ...policy, runPence: ceiling }))
  assert.equal((await run(request)).status, "budget")
  assert.equal((await run({ ...request, steps: ["attack"] })).status, "preview")
  assert(await saveAiPolicy(pool, scope, 2, policy))
  assert.equal((await execute(request, preview, 0)).status, "expired")
  // A local request can name an earlier revision. Its UUID still occupies the same private thread.
  const paid = { ...request, steps: ["review"] }
  const occupied = await run(paid)
  assert(await answerDocumentConversation(pool, scope, {
    conversation, id: occupied.approval.split(".")[2], revision: 1, text: "Show references",
  }))
  assert.equal((await execute(paid, occupied, 0)).status, "duplicate")
  assert.equal(sent.length, 0)
  const mixed = await run(request)
  assert.equal((await execute(request, mixed, 0)).status, "completed")
  assert.equal((await execute(request, mixed, 1)).status, "completed")
  const pair = await Promise.all([execute(request, mixed, 2), execute(request, mixed, 2)])
  assert.deepEqual(pair.map(result => result.status).sort(), ["completed", "duplicate"])
  assert.equal(sent.length, 1)
  assert.equal(sent[0].input, mixed.quotes[2].call.input)
  assert.equal(sent[0].instructions, mixed.quotes[2].call.instructions)
  // A malformed paid answer retains its charge and must not grant another dispatch.
  invalid = true
  assert.deepEqual(await execute(request, mixed, 3), { status: "invalidReview", index: 3, pence: 1 })
  assert.equal((await execute(request, mixed, 3)).status, "duplicate")
  assert.equal(sent.length, 2)
  assert.equal((await readAiPolicy(pool, scope)).spentPence, 2)
  const reopen = (await openDocumentConversations(pool, scope)).find(thread => thread.id === conversation)
  const answers = reopen.messages.filter(message => message.role === "assistant").slice(-3)
  assert.equal(new Set(answers.map(answer => answer.plan.id)).size, 1)
  assert.deepEqual(answers.map(answer => answer.plan.stepIndex), [0, 1, 2])
  assert.equal(answers[2].plan.maxPence, mixed.maxPence)
  const interrupted = await run(request)
  assert.equal((await execute(request, interrupted, 0)).status, "completed")
  assert(await saveAiPolicy(pool, scope, 3, disabledAiPolicy()))
  assert.equal((await execute(request, interrupted, 1)).status, "denied")
  assert(await saveAiPolicy(pool, scope, 4, policy))
  const changed = await run(request)
  assert.equal((await execute(request, changed, 0)).status, "completed")
  assert.equal((await save(2, 10)).status, "saved")
  assert.equal((await execute(request, changed, 1)).status, "stale")
  assert.equal(sent.length, 2)

  // Planning is separately approved and charged, even when advice is discarded.
  const planning = { conversation, revision: 3, locale: "ru", goal: "Проверь договор", route: modelFor("review"), depth: "auto" }
  const advise = (changes, approval) => runReviewPlanner(pool, scope, "fixture-signing-key", { ...planning, ...changes }, approval)
  const before = await openDocumentConversations(pool, scope)
  assert.equal((await advise({ conversation: randomUUID() })).status, "denied")
  assert.equal((await advise({ revision: 2 })).status, "denied")
  const advice = await advise()
  assert.equal(advice.status, "preview")
  const payload = JSON.parse(advice.input)
  assert.deepEqual(Object.keys(payload).sort(), ["goal", "tools"])
  assert.deepEqual(Object.keys(payload.tools).sort(), ["attack", "integrity", "memory", "review", "scenarios"])
  assert.equal(payload.goal, planning.goal)
  for (const changes of [{ conversation: other }, { goal: "Attack my contract" }, { locale: "en-GB" }]) {
    assert.equal((await advise(changes, advice.approval)).status, "expired")
  }
  assert.equal(sent.length, 2)
  assert.deepEqual(await advise({}, advice.approval), { status: "invalidPlan", pence: 1 })
  assert.equal(sent[2].input, advice.input)
  assert.equal(sent[2].instructions, advice.instructions)
  assert.equal((await advise({}, advice.approval)).status, "duplicate")
  const charge = await withOrganisationRead(pool, scope, client => client.query(
    "SELECT fields, actual_pence FROM crossclause.ai_budget_reservation WHERE request_id = $1", [advice.approval.split(".")[0]]))
  assert.deepEqual(charge.rows, [{ fields: ["question"], actual_pence: 1 }])
  assert.deepEqual(await openDocumentConversations(pool, scope), before)
  const withdrawn = await advise()
  assert(await saveAiPolicy(pool, scope, 5, { ...policy, fields: ["question"] }))
  assert.equal((await advise({}, withdrawn.approval)).status, "denied")
  assert.equal(sent.length, 3)
  assert(await saveAiPolicy(pool, scope, 6, policy))
  const inFlight = await advise()
  duringCall = async () => assert.equal((await save(3, 14)).status, "saved")
  assert.deepEqual(await advise({}, inFlight.approval), { status: "withheld", pence: 1 })
  assert.equal(sent.length, 4)
  assert.equal((await readAiPolicy(pool, scope)).spentPence, 4)
} finally {
  transport.mock.restore()
  await pool.end()
}
