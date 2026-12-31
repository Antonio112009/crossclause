// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mock } from "node:test"
import { Pool } from "pg"
import { modelFor } from "../../../src/lib/model-chat.ts"
import { disabledAiPolicy } from "../../../src/lib/ai-policy.ts"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { createContract, saveContract } from "../../../src/server/contracts.ts"
import { startDocumentConversation } from "../../../src/server/document-conversations.ts"
import { reviewNegotiation } from "../../../src/server/negotiation.ts"
import { runPlanNegotiation } from "../../../src/server/plan-negotiation.ts"
import { listOrganisations, withOrganisationRead } from "../../../src/server/organisations.ts"
import { createProject } from "../../../src/server/projects.ts"
import { advice, change, returned, terms } from "./advice.mjs"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const sent = []
const transport = mock.method(globalThis, "fetch", async (_url, options) => {
  const body = JSON.parse(options.body)
  sent.push(body)
  const findings = sent.length === 1 ? [advice[0]] : [advice[1]]
  return Response.json({ model: body.model, status: "completed", usage: { input_tokens: 100, output_tokens: 100 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify({ findings }) }] }] })
})
try {
  const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const scope = { actorId, organisationId, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Plan comparison"))
  assert(await createContract(pool, scope, "Fictional commission"))
  const order = ["payment", "services", "termination"]
  const clauses = Object.fromEntries(order.map((id, index) => [id, {
    type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: terms[index] }] }],
  }]))
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft: { order, clauses } })).revision, 2)
  const conversation = randomUUID()
  assert(await startDocumentConversation(pool, scope, conversation, "Check payment"))
  const basis = await withOrganisationRead(pool, scope, async client => (await client.query(
    "SELECT extract(epoch FROM created_at)::text AS created FROM crossclause.contract WHERE contract_id = $1",
    [scope.contractId])).rows[0].created)
  const policy = { enabled: true, provider: "openai", purposes: ["review"], fields: ["question", "document"],
    projectIds: [scope.projectId], maxBytes: 16384, retentionDays: 30, monthlyPence: 1000, runPence: 500 }
  const negotiation = { clause: "payment", incoming: returned, confirmed: true }
  const request = { conversation, revision: 2, locale: "en-GB", role: "supplier", route: modelFor("review"),
    depth: "auto", steps: ["negotiation"], negotiation, goal: "Private strategy for a late payment." }
  const settlements = []
  const issue = () => ({ id: randomUUID(), issued: String(Date.now()) })
  const batch = { contractCreated: basis, issuance: issue(), version: 2, settled: pence => settlements.push(pence) }
  const run = (patch = {}, approval, context = batch) =>
    runPlanNegotiation(pool, scope, "fixture-secret", { ...request, ...patch }, context, approval)
  assert(await saveAiPolicy(pool, scope, 0, policy))
  assert.equal((await run({}, undefined, { ...batch, version: 1 })).status, "denied")
  assert(await saveAiPolicy(pool, scope, 1, { ...policy, purposes: ["review", "drafting"] }))
  for (const patch of [{ confirmed: false }, { incoming: " " }, { incoming: terms[0] }, { clause: "1" },
    { clause: "clause-" + randomUUID() }, { send: true }]) {
    assert.equal((await run({ negotiation: { ...negotiation, ...patch } })).status, "invalid")
  }
  const preview = await run()
  assert.equal(preview.status, "preview")
  assert.equal((await run()).approval, preview.approval)
  assert.deepEqual(JSON.parse(preview.input).changes, [{ item: 1, ...change }])
  assert(!preview.input.includes(request.goal))
  const ordinary = { sent: 2, revision: 2, locale: "en-GB", replyLocale: "en-GB", role: request.role,
    route: request.route, depth: request.depth, changes: [change] }
  assert.equal((await reviewNegotiation(pool, scope, "fixture-secret", ordinary, preview.approval)).status, "expired")
  assert.equal((await run({ negotiation: { ...negotiation, incoming: returned.replace("45", "60") } }, preview.approval)).status, "expired")
  assert.equal((await run({}, preview.approval, { ...batch, contractCreated: "0" })).status, "denied")
  assert.equal(sent.length, 0)
  assert.equal((await run({}, preview.approval)).status, "reviewed")
  assert.equal(sent[0].input, preview.input)
  assert.equal((await run({}, preview.approval)).status, "duplicate")
  const retry = { ...batch, issuance: issue() }
  const next = await run({}, undefined, retry)
  assert.equal((await run({}, next.approval, retry)).status, "invalidReview")
  assert.equal(settlements.length, 2)
  assert.equal((await readAiPolicy(pool, scope)).spentPence, settlements[0] + settlements[1])
  const revoked = { ...batch, issuance: issue() }
  const old = await run({}, undefined, revoked)
  assert(await saveAiPolicy(pool, scope, 2, disabledAiPolicy()))
  assert.equal((await run({}, old.approval, revoked)).status, "denied")
  assert.equal(sent.length, 2)
} finally {
  transport.mock.restore()
  await pool.end()
}
