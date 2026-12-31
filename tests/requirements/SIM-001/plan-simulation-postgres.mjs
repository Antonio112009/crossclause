// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mock } from "node:test"
import { Pool } from "pg"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { runChatReviewPlan } from "../../../src/server/chat-review-plan.ts"
import { createContract, saveContract } from "../../../src/server/contracts.ts"
import { openDocumentConversations, startDocumentConversation } from "../../../src/server/document-conversations.ts"
import { listOrganisations } from "../../../src/server/organisations.ts"
import { createProject } from "../../../src/server/projects.ts"
import { runSimulation } from "../../../src/server/simulation.ts"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const calls = []
const quote = "The balance is payable on approval."
const citations = [{ clause: "1", quote }]
const assessment = {
  claimant: { strength: "Published work.", weakness: "No written record.", concession: "Offer an inspection." },
  respondent: { strength: "Approval is disputed.", weakness: "The work was used.", concession: "Consider part payment." },
  disputed: "Was the deliverable approved?", missing: "The confirmation email.", reasoning: "The authorisation is disputed.", citations,
}
let malformed
let onDispatch
const transport = mock.method(globalThis, "fetch", async (url, options) => {
  assert.equal(url, "https://api.openai.com/v1/responses")
  const body = JSON.parse(options.body)
  const payload = JSON.parse(body.input)
  calls.push(payload)
  if (onDispatch) await onDispatch(payload)
  const { role, round } = payload
  const output = role === malformed ? { invented: true } : role === "arbiter" ? assessment :
    { argument: role + " statement " + round, citations }
  return Response.json({ model: body.model, status: "completed", usage: { input_tokens: 100, output_tokens: 100 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify(output) }] }] })
})

try {
  const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
  const [organisation] = await listOrganisations(pool, actorId)
  const scope = { actorId, organisationId: organisation.id, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Planning"))
  assert(await createContract(pool, scope, "Design agreement"))
  const save = async (base, text) => assert.equal((await saveContract(pool, scope, {
    requestId: randomUUID(), base, draft: { order: ["payment"], clauses: {
      payment: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] },
    } },
  })).status, "saved")
  await save(1, quote)
  const conversation = randomUUID()
  assert(await startDocumentConversation(pool, scope, conversation, "Planned checks"))
  const secret = "simulation-fixture-signing-key"
  const request = { conversation, revision: 2, locale: "en-GB", role: "supplier", profile: "difficult", depth: "low",
    goal: "Private goal outside the dispute", issue: "Did the client approve the work?", steps: ["simulation", "integrity"] }
  const run = (dispatch, changes) => runChatReviewPlan(pool, scope, secret, { ...request, ...changes }, dispatch)
  const perform = (plan, stageApproval, index = 0) => run({ approval: plan.approval, index, stageApproval })
  const independent = cmd => runSimulation(pool, scope, secret, { conversation, ...cmd })
  const cases = async () => (await independent({ action: "list" })).simulations
  let version = 0
  const grant = async (changes = {}) => assert(await saveAiPolicy(pool, scope, version++, {
    enabled: true, provider: "openai", purposes: ["review"], projectIds: [scope.projectId],
    fields: ["question", "document", "history"], maxBytes: 32000, retentionDays: 30, monthlyPence: 2000, runPence: 500,
    ...changes,
  }))
  await grant({ fields: ["question", "document"] })
  assert.equal((await run()).status, "denied")
  await grant()
  process.env.CROSSCLAUSE_DISPUTE_SIMULATION = "0"
  assert.equal((await run()).status, "denied")
  process.env.CROSSCLAUSE_DISPUTE_SIMULATION = "1"
  assert.equal((await run(undefined, { issue: "" })).status, "invalid")
  const first = await run()
  assert.equal(first.status, "preview")
  const opening = first.quotes[0].calls
  assert.deepEqual(opening.map(item => item.role), ["claimant", "respondent"])
  assert(opening.every(call => call.depth === "low" && !call.input.includes(request.goal)))
  const openingCost = opening.reduce((sum, call) => sum + call.maxPence, 0)
  assert(first.maxPence > openingCost)
  assert.deepEqual(await cases(), [])
  await grant({ runPence: openingCost })
  assert.equal((await run()).status, "budget")
  await grant()
  const plan = await run()
  assert.equal((await perform(plan, "invalid")).status, "expired")
  assert.equal((await run({ approval: plan.approval, index: 0 }, { issue: "Another dispute" })).status, "expired")
  assert.deepEqual(await cases(), [])
  const stage = await perform(plan)
  assert.equal(stage.status, "stage")
  assert.deepEqual(stage.preview.calls, opening)
  assert.equal((await perform(plan, undefined, 1)).status, "order")
  const advance = { action: "advance", id: stage.simulation.id, version: stage.simulation.version }
  const separate = await independent(advance)
  assert.equal(separate.status, "preview")
  assert.equal((await independent({ ...advance, approval: stage.preview.approval })).status, "expired")
  assert.equal((await perform(plan, separate.approval)).status, "expired")
  assert.equal(calls.length, 0)
  const round2 = await perform(plan, stage.preview.approval)
  assert.equal(round2.status, "stage")
  assert.equal(round2.pence, 2)
  assert.equal(calls.length, 2)
  assert(calls.every(call => call.transcript.length === 0 && !JSON.stringify(call).includes(request.goal)))
  assert.equal((await perform(plan, stage.preview.approval)).status, "expired")
  assert.equal((await perform(plan)).status, "stage")
  assert.equal(calls.length, 2)
  const arbiter = await perform(plan, round2.preview.approval)
  assert.equal(arbiter.status, "stage")
  assert.equal(arbiter.pence, 4)
  assert.equal(calls.length, 4)
  assert(calls.slice(2).every(call => call.transcript.length === 2))
  assert.deepEqual(arbiter.preview.calls.map(call => call.role), ["arbiter"])
  const done = await perform(plan, arbiter.preview.approval)
  assert.equal(done.status, "completed")
  assert.equal(done.pence, 5)
  assert.equal(calls.length, 5)
  assert.equal(calls[4].transcript.length, 4)
  assert.equal((await perform(plan, arbiter.preview.approval)).status, "duplicate")
  assert.equal((await perform(plan, undefined, 1)).status, "completed")
  const thread = (await openDocumentConversations(pool, scope)).find(item => item.id === conversation)
  const message = thread.messages[1]
  assert(message.text.includes(assessment.reasoning) && message.text.includes(assessment.missing))
  assert.equal(message.plan.chargedPence, 5)
  assert.equal(message.passages[0].clause, "payment")
  assert.equal(message.passages[0].revision, 2)
  assert(!JSON.stringify(thread).includes("claimant statement"))
  assert.equal((await cases())[0].statements.length, 4)
  assert.equal((await readAiPolicy(pool, scope)).spentPence, 5)

  // A paid invalid contribution blocks both approval reuse and the next check.
  const bad = await run()
  const pending = await perform(bad)
  malformed = "respondent"
  const invalid = await perform(bad, pending.preview.approval)
  assert.equal(invalid.status, "invalidReview")
  assert.equal(invalid.pence, 2)
  assert.equal((await perform(bad, pending.preview.approval)).status, "stale")
  assert.equal((await perform(bad, undefined, 1)).status, "order")
  assert.equal(calls.length, 7)
  assert.equal((await cases())[0].statements.length, 1)
  malformed = undefined

  // A standalone continuation is separately priced. It cannot manufacture
  // progress for the plan, even when the editor owns both cases.
  const detached = await run()
  const assigned = await perform(detached)
  const cmd = { action: "advance", id: assigned.simulation.id, version: assigned.simulation.version }
  const fresh = await independent(cmd)
  assert.equal((await independent({ ...cmd, approval: fresh.approval })).status, "saved")
  assert.equal((await perform(detached)).status, "stale")
  assert.equal(calls.length, 9)
  const revoked = await run()
  const previous = await perform(revoked)
  await grant({ fields: ["question", "document"] })
  assert.equal((await perform(revoked, previous.preview.approval)).status, "denied")
  assert.equal(calls.length, 9)
  await grant()
  const changed = await run()
  const quoted = await perform(changed)
  onDispatch = async item => { if (item.role === "respondent") await save(2, "The balance is due on receipt.") }
  const stale = await perform(changed, quoted.preview.approval)
  assert.equal(stale.status, "stale")
  assert.equal(stale.pence, 2)
  assert.equal(calls.length, 11)
  assert.equal((await readAiPolicy(pool, scope)).spentPence, 11)
  assert.equal((await perform(changed)).status, "stale")

  // A paid round has no chat receipt until the final assessment. Its parent
  // must still be unavailable to a competing local continuation.
  onDispatch = undefined
  await save(3, quote)
  const review = { conversation: randomUUID(), revision: 4 }
  assert(await startDocumentConversation(pool, scope, review.conversation, "Adaptive dispute"))
  const local = { ...review, issue: undefined, steps: ["integrity"] }
  const preview = await run(undefined, local)
  assert.equal(preview.status, "preview")
  const saved = await run({ approval: preview.approval, index: 0 }, local)
  assert.equal(saved.status, "completed")
  const after = saved.conversation.messages.at(-2).id
  const dispute = { ...review, after, steps: ["simulation"] }
  const competing = { ...local, after, steps: ["scenarios"] }
  const simulation = await run(undefined, dispute)
  const alternative = await run(undefined, competing)
  assert.equal(simulation.status, "preview")
  assert.equal(alternative.status, "preview")
  assert.equal(alternative.maxPence, 0)
  const proceed = stageApproval => run({ approval: simulation.approval, index: 0, stageApproval }, dispute)
  const start = await proceed()
  assert.equal(start.status, "stage")
  const second = await proceed(start.preview.approval)
  assert.equal(second.status, "stage")
  assert.equal(second.pence, 2)
  const rejected = await run({ approval: alternative.approval, index: 0 }, competing)
  const repriced = await run(undefined, competing)
  for (const result of [rejected, repriced]) assert(["stale", "duplicate", "busy"].includes(result.status), result.status)
  assert.equal(calls.length, 13)
  const final = await proceed(second.preview.approval)
  assert.equal(final.status, "stage")
  const completed = await proceed(final.preview.approval)
  assert.equal(completed.status, "completed")
  assert.equal(completed.pence, 5)
  assert.deepEqual(completed.conversation.messages.filter(m => m.plan).map(m => m.plan.steps[m.plan.stepIndex]),
    ["integrity", "simulation"])
  assert.equal(calls.length, 16)
  assert.equal((await readAiPolicy(pool, scope)).spentPence, 16)
} finally {
  transport.mock.restore()
  await pool.end()
}
