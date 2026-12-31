// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mock } from "node:test"
import { Pool } from "pg"
import { planKinds } from "../../../src/lib/chat-review-plan.ts"
import { modelFor } from "../../../src/lib/model-chat.ts"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { runChatReviewPlan } from "../../../src/server/chat-review-plan.ts"
import { changeContractReviewDates, createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { openDocumentConversations } from "../../../src/server/document-conversations.ts"
import { listOrganisations } from "../../../src/server/organisations.ts"
import { manageMemory } from "../../../src/server/party-memory.ts"
import { createProject } from "../../../src/server/projects.ts"
import { runReviewPlanner } from "../../../src/server/review-planner.ts"
import { advice, returned } from "../NEG-002/advice.mjs"
import { agreement, assessment as verdict, position } from "../SIM-002/simulation-fixture.mjs"
import { assessment, feed, sectionUrl, statute } from "../LAW-005/research-fixture.mjs"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const secret = "synthetic-specialist-test"
const sent = []
const lookups = []
const steps = planKinds.map(kind => ({ kind, reason: "Test the specified scope." }))
const transport = mock.method(globalThis, "fetch", async (url, options) => {
  if (url !== "https://api.openai.com/v1/responses") {
    lookups.push(url)
    const section = [3, 11].find(n => url === sectionUrl(n) + "/data.xml")
    assert(section || url.startsWith("https://caselaw.nationalarchives.gov.uk/atom.xml?"))
    return new Response(section ? statute(section) : feed, { headers: { "content-type": "application/xml" } })
  }
  const { input, model } = JSON.parse(options.body)
  const data = JSON.parse(input)
  sent.push(data)
  const answer = data.tools ? { steps } : data.changes ? { findings: [advice[0]] } :
    data.statutes ? { summary: "Check whether the clause applies.", sources: ["S1"], edits: [] } :
    data.role === "arbiter" ? verdict : data.round ? position(data.role, data.round) :
    { summary: "No supported findings.", findings: [] }
  return Response.json({ model, status: "completed", usage: { input_tokens: 180, output_tokens: 160 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify(answer) }] }] })
})
try {
  const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const scope = { actorId, organisationId, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Project Oak"))
  assert(await createContract(pool, scope, "Design services", undefined, { code: "EW", customName: null }))
  const order = agreement.map(() => "clause-" + randomUUID())
  const clauses = Object.fromEntries(order.map((id, i) => [id, {
    type: "doc", attrs: { title: agreement[i].heading },
    content: [{ type: "paragraph", content: [{ type: "text", text: agreement[i].text }] }],
  }]))
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft: { order, clauses } })).status, "saved")
  assert.equal((await changeContractReviewDates(pool, scope, { requestId: randomUUID(), base: 2,
    dates: { assessment, execution: "2025-07-01" } })).status, "saved")
  assert(await saveAiPolicy(pool, scope, 0, {
    enabled: true, provider: "openai", purposes: ["review", "drafting"], projectIds: [scope.projectId],
    fields: ["question", "clause", "document", "history"], maxBytes: 32768, retentionDays: 30, monthlyPence: 5000, runPence: 1000,
  }))
  const fact = { kind: "confirmed", text: "Our deposit is uninsured.", source: "Private accounts", clientId: null }
  const { facts: [{ id, version }] } = await manageMemory(pool, scope, { action: "remember", fact })
  const [{ id: conversation }] = await openDocumentConversations(pool, scope)
  const task = { conversation, revision: 3, locale: "en-GB", route: modelFor("review"), depth: "auto", goal: "Run every check" }
  const plan = approval => runReviewPlanner(pool, scope, secret, task, approval)
  const price = await plan()
  assert.equal(price.status, "preview")
  const proposal = await plan(price.approval)
  assert.equal(proposal.status, "planned")
  assert.deepEqual(proposal.steps, steps)
  assert.deepEqual(Object.keys(sent[0].tools).sort(), planKinds.toSorted())
  assert.deepEqual(Object.keys(sent[0]).sort(), ["goal", "tools"])

  const input = { ...task, steps: proposal.steps.map(step => step.kind), profile: "difficult", role: "supplier",
    memory: [{ id, version }], issue: "Who must prove the release date?",
    negotiation: { clause: order[0], incoming: returned, confirmed: true },
    research: { clause: order[1], topic: "liability", route: modelFor("drafting"), depth: "auto" } }
  const run = dispatch => runChatReviewPlan(pool, scope, secret, input, dispatch)
  const quote = await run()
  assert.equal(quote.status, "preview")
  assert.equal(quote.quotes.length, 8)
  assert.equal(quote.maxPence, quote.quotes.reduce((sum, item) => sum + item.maxPence, 0))
  const snapshot = quote.quotes.find(item => item.kind === "research").snapshot
  assert.equal(lookups.length, 3)
  assert.equal(sent.length, 1)
  let total = 0
  for (const [index, kind] of input.steps.entries()) {
    const dispatch = { index, approval: quote.approval, snapshot }
    let response = await run(dispatch)
    if (kind === "simulation") {
      for (const count of [2, 2, 1]) {
        assert.equal(response.status, "stage")
        assert.equal(response.preview.calls.length, count)
        response = await run({ ...dispatch, stageApproval: response.preview.approval })
      }
    }
    assert.equal(response.status, "completed", kind + " " + response.status)
    if (kind === "negotiation") assert.equal(response.negotiation.counter, advice[0].counter)
    total += response.pence
  }
  assert(total > 0 && total <= quote.maxPence)
  assert.equal((await readAiPolicy(pool, scope)).spentPence, total + proposal.pence)
  const [thread] = await openDocumentConversations(pool, scope)
  const results = thread.messages.filter(message => message.plan)
  assert.deepEqual(results.map(item => item.plan.steps[item.plan.stepIndex]), input.steps)
  assert.equal(new Set(results.map(item => item.plan.id)).size, 1)
  assert.equal(lookups.length, 3)
  assert.equal(sent.length, 10)
  for (const token of [fact.text, fact.source, advice[0].counter, scope.contractId]) assert(!JSON.stringify(sent).includes(token))
  assert.equal(sent.filter(call => JSON.stringify(call).includes(returned)).length, 1)
  assert.equal(sent.filter(call => JSON.stringify(call).includes(input.issue)).length, 5)
  for (const token of [fact.text, fact.source, returned, advice[0].ourRisk]) assert(!JSON.stringify(thread).includes(token))
  assert.equal((await readContract(pool, scope)).revision, 3)
} finally {
  transport.mock.restore()
  await pool.end()
}
