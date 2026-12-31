// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mock } from "node:test"
import { Pool } from "pg"
import { modelFor } from "../../../src/lib/model-chat.ts"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { runChatReviewPlan } from "../../../src/server/chat-review-plan.ts"
import { createContract, saveContract } from "../../../src/server/contracts.ts"
import { openDocumentConversations, startDocumentConversation } from "../../../src/server/document-conversations.ts"
import { listOrganisations, withOrganisationRead } from "../../../src/server/organisations.ts"
import { manageMemory } from "../../../src/server/party-memory.ts"
import { createProject } from "../../../src/server/projects.ts"
import { runReviewPlanner } from "../../../src/server/review-planner.ts"
import { agreement } from "./review-plan-fixture.mjs"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const sent = []
const secret = "synthetic-replanning-secret"
const advice = [{ kind: "attack", reason: "The review found a contradiction. Test how the other party could exploit it." }]
let steps = advice
let duringCall
const transport = mock.method(globalThis, "fetch", async (url, options) => {
  assert.equal(url, "https://api.openai.com/v1/responses")
  const body = JSON.parse(options.body)
  sent.push(body)
  if (duringCall) await duringCall()
  const answer = JSON.parse(body.input).tools ? { steps } : { summary: "Private review.", findings: [{
    kind: "contradiction", severity: "high", title: "Conflicting invoice terms", party: "Supplier",
    risk: "The counterparty could rely on a later deadline.", question: "Which date controls?",
    evidence: agreement.map(({ clause, text }) => ({ clause, quote: text })), edits: [],
  }] }
  return Response.json({ model: body.model, status: "completed", usage: { input_tokens: 85, output_tokens: 30 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify(answer) }] }] })
})

try {
  const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const scope = { actorId, organisationId, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Private adaptation"))
  assert(await createContract(pool, scope, "Invoicing"))
  const order = agreement.map(() => "clause-" + randomUUID())
  const clauses = Object.fromEntries(agreement.map(({ heading, text }, i) => [order[i], {
    type: "doc", attrs: { title: heading }, content: [{ type: "paragraph", content: [{ type: "text", text }] }],
  }]))
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft: { order, clauses } })).status, "saved")
  const [{ id: conversation }] = await openDocumentConversations(pool, scope)
  const other = randomUUID()
  assert(await startDocumentConversation(pool, scope, other, "Private separate thread"))
  const policy = { enabled: true, provider: "openai", purposes: ["review"], projectIds: [scope.projectId],
    fields: ["question", "document"], maxBytes: 16_384, retentionDays: 30, monthlyPence: 1000, runPence: 500 }
  assert(await saveAiPolicy(pool, scope, 0, policy))
  const fact = { kind: "hypothetical", text: "Private deposit insurance.", source: "Internal memo", clientId: null }
  const { facts: [{ id, version }] } = await manageMemory(pool, scope, { action: "remember", fact })
  const plan = { conversation, revision: 2, goal: "Earlier private goal.", locale: "en-GB", role: "supplier",
    profile: "difficult", steps: ["memory", "review", "scenarios"], memory: [{ id, version }] }
  const run = dispatch => runChatReviewPlan(pool, scope, secret, plan, dispatch)
  const quote = await run()
  assert.equal(quote.status, "preview")
  const execute = index => run({ approval: quote.approval, index })
  const memory = await execute(0)
  assert.equal(memory.status, "completed")
  const first = memory.conversation.messages.at(-2).id
  const job = { conversation, revision: 2, goal: "Reconsider the next steps.", locale: "en-GB", route: modelFor("review"), depth: "auto" }
  const ask = (after, approval, change = {}) => runReviewPlanner(pool, scope, secret, { ...job, after, ...change }, approval)
  assert.equal((await ask(first)).status, "denied")
  assert(await saveAiPolicy(pool, scope, 1, { ...policy, fields: [...policy.fields, "history"] }))
  const previous = await ask(first)
  assert.equal(previous.status, "preview")
  assert.equal((await ask(first, previous.approval, { progress: [] })).status, "invalid")
  assert.equal((await ask(first, previous.approval, { conversation: other })).status, "denied")
  assert.equal((await ask("invalid")).status, "invalid")
  assert.equal((await ask(randomUUID())).status, "denied")
  assert.equal(sent.length, 0)

  // A new plan supersedes the earlier checkpoint, even with identical memory counts.
  const fresh = await run()
  assert.equal(fresh.status, "preview")
  const advance = index => run({ approval: fresh.approval, index })
  const nextMemory = await advance(0)
  const second = nextMemory.conversation.messages.at(-2).id
  assert.equal((await ask(first, previous.approval)).status, "denied")
  assert.equal((await ask(second, previous.approval)).status, "expired")
  assert.equal(sent.length, 0)
  const review = await advance(1)
  assert.equal(review.status, "completed")
  const after = review.conversation.messages.at(-2).id
  const preview = await ask(after)
  assert.equal(preview.status, "preview")
  const input = JSON.parse(preview.input)
  assert.deepEqual(Object.keys(input).sort(), ["goal", "progress", "tools"])
  assert.equal(input.goal, job.goal)
  assert.deepEqual(input.progress, { completed: [
    { kind: "memory", checked: 1, attention: 1 }, { kind: "review", findings: 1, high: 1, contradictions: 1 },
  ], pending: ["scenarios"] })
  assert.deepEqual(Object.keys(input.tools).sort(), ["attack", "integrity", "scenarios"])
  for (const value of [first, after, conversation, plan.goal, fact.source, fact.text, agreement[0].text, "Private review.", "invoice terms"]) {
    assert(!preview.input.includes(value))
  }
  const restricted = await ask(after, undefined, { goal: "Do not run scenarios or attack." })
  assert.deepEqual(Object.keys(JSON.parse(restricted.input).tools), ["integrity"])
  assert.deepEqual(JSON.parse(restricted.input).progress.pending, [])
  assert.equal((await ask(after, restricted.approval)).status, "expired")
  assert.equal(sent.length, 1)
  const result = await ask(after, preview.approval)
  assert.deepEqual(result, { status: "planned", steps: advice, pence: 1 })
  assert.equal(sent[1].input, preview.input)
  assert.equal(sent[1].instructions, preview.instructions)
  assert.equal((await ask(after, preview.approval)).status, "duplicate")
  const charge = await withOrganisationRead(pool, scope, client => client.query(
    "SELECT fields, actual_pence FROM crossclause.ai_budget_reservation WHERE request_id = $1", [preview.approval.split(".")[0]]))
  assert.deepEqual(charge.rows, [{ fields: ["question", "history"], actual_pence: 1 }])
  steps = [{ kind: "review", reason: "Repeat a completed check." }]
  assert.deepEqual(await ask(after, (await ask(after)).approval), { status: "invalidPlan", pence: 1 })
  steps = []
  assert.deepEqual(await ask(after, (await ask(after)).approval), { status: "planned", steps: [], pence: 1 })
  duringCall = async () => assert.equal((await advance(2)).status, "completed")
  assert.deepEqual(await ask(after, (await ask(after)).approval), { status: "withheld", pence: 1 })
  assert.equal((await ask(after)).status, "denied")
  assert.equal(sent.length, 5)
  assert.equal((await readAiPolicy(pool, scope)).spentPence, 5)
} finally {
  transport.mock.restore()
  await pool.end()
}
