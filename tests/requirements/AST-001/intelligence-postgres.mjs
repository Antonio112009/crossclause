// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mock } from "node:test"
import { Pool } from "pg"
import { modelFor } from "../../../src/lib/model-chat.ts"
import { managePlaybooks } from "../../../src/server/agent-playbooks.ts"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { createOrganisationClient, linkProjectClient, listProjectClientLinks, unlinkProjectClient } from "../../../src/server/clients.ts"
import { createContract, saveContract } from "../../../src/server/contracts.ts"
import { listOrganisations, withOrganisationRead } from "../../../src/server/organisations.ts"
import { runPlaybookIntelligence } from "../../../src/server/playbook-intelligence.ts"
import { createProject } from "../../../src/server/projects.ts"
import { agreement } from "./review-plan-fixture.mjs"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const secret = randomUUID()
const sent = []
let duringCall
const transport = mock.method(globalThis, "fetch", async (url, options) => {
  assert.equal(url, "https://api.openai.com/v1/responses")
  const body = JSON.parse(options.body)
  sent.push(body)
  if (duringCall) await duringCall()
  return Response.json({ model: body.model, status: "completed", usage: { input_tokens: 85, output_tokens: 30 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: '{"matches":[]}' }] }] })
})
try {
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const scope = { actorId, organisationId, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Accounts"))
  assert(await createContract(pool, scope, "Supplier terms"))
  const order = agreement.map(() => "clause-" + randomUUID())
  const clauses = Object.fromEntries(agreement.map(({ heading, text }, i) => [order[i], {
    type: "doc", attrs: { title: heading }, content: [{ type: "paragraph", content: [{ type: "text", text }] }],
  }]))
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft: { order, clauses } })).status, "saved")
  const clientId = randomUUID()
  assert(await createOrganisationClient(pool, scope, clientId, "Private counterparty"))
  assert(await linkProjectClient(pool, scope, clientId))
  const selected = { id: randomUUID(), version: 1 }
  const legacy = { id: randomUUID(), version: 1 }
  const input = { name: "Invoice review", goal: "Check the deadline.", clientId, contractType: "Supply",
    role: "supplier", profile: "nonPayment", steps: ["integrity", "review"], pause: "each",
    rules: [{ name: "Local rule", mode: "forbidden", phrase: "This stays local", severity: "high" }] }
  const criteria = ["The invoice must be payable in no more than fourteen days."]
  const save = async (id, version, input) => assert.equal(
    (await managePlaybooks(pool, scope, secret, { action: "save", id, version, input })).status, "ok")
  await save(legacy.id, 0, input)
  await save(selected.id, 0, { ...input, criteria })
  await save(randomUUID(), 0, { ...input, name: "Unrelated private plan" })

  const policy = { enabled: true, provider: "openai", purposes: ["review"], projectIds: [scope.projectId],
    fields: ["question", "document"], maxBytes: 16_384, retentionDays: 30, monthlyPence: 1000, runPence: 500 }
  const base = { revision: 2, locale: "en-GB", route: modelFor("review"), depth: "auto" }
  const draft = { ...base, action: "draft", description: "We require payment within fourteen days." }
  const recommend = { ...base, action: "recommend", candidates: [selected] }
  const assess = { ...base, action: "assess", playbook: selected }
  const run = (request, approval) => runPlaybookIntelligence(pool, scope, secret, request, approval)
  const preview = async request => {
    const result = await run(request)
    assert.equal(result.status, "preview")
    assert(result.maxPence > 0)
    assert(!("data" in result))
    return result
  }
  assert.equal((await run(draft)).status, "denied")
  assert(await saveAiPolicy(pool, scope, 0, { ...policy, fields: ["question"] }))
  assert.equal((await run(recommend)).status, "denied")
  assert.equal((await run(assess)).status, "denied")
  const draftQuote = await preview(draft)
  const description = JSON.parse(draftQuote.input)
  assert.deepEqual(Object.keys(description).sort(), ["description", "tools"])
  assert.equal(description.description, draft.description)
  assert.deepEqual(Object.keys(description.tools).sort(), ["integrity", "memory", "scenarios"])
  assert.equal((await run({ ...draft, description: "Different goal" }, draftQuote.approval)).status, "expired")
  assert.equal(sent.length, 0)
  // An unusable model answer is still metered. Drafts disclose no agreement.
  assert.deepEqual(await run(draft, draftQuote.approval), { status: "invalidAnswer", pence: 1 })
  const charge = await withOrganisationRead(pool, scope, client => client.query(
    "SELECT fields FROM crossclause.ai_budget_reservation WHERE request_id = $1", [draftQuote.approval.split(".")[0]]))
  assert.deepEqual(charge.rows, [{ fields: ["question"] }])
  assert(await saveAiPolicy(pool, scope, 1, { ...policy, runPence: 0 }))
  assert.equal((await run(recommend)).status, "budget")
  assert(await saveAiPolicy(pool, scope, 2, policy))
  assert.equal((await run({ ...assess, revision: 1 })).status, "denied")
  assert.equal((await run({ ...assess, criteria })).status, "invalid")
  assert.equal((await run({ ...recommend, candidates: [selected, selected] })).status, "invalid")
  assert.equal((await run({ ...recommend, candidates: [selected, { id: randomUUID(), version: 1 }] })).status, "changed")
  assert.deepEqual(JSON.parse((await preview(assess)).input), { criteria, role: "supplier", clauses: agreement })
  assert.deepEqual(JSON.parse((await preview({ ...assess, playbook: legacy })).input).criteria, [input.goal])
  const quote = await preview(recommend)
  assert.deepEqual(JSON.parse(quote.input), { candidates: [
    { name: input.name, contractType: input.contractType, goal: input.goal, criteria },
  ], clauses: agreement })
  // Updating only a local preference still invalidates a prior approval.
  await save(selected.id, 1, { ...input, criteria, pause: "high" })
  assert.equal((await run(recommend, quote.approval)).status, "changed")
  const current = { ...recommend, candidates: [{ id: selected.id, version: 2 }] }
  assert.equal((await run(current, quote.approval)).status, "expired")
  const next = await preview(current)
  assert.equal(next.input, quote.input)
  assert.equal(sent.length, 1)
  assert.deepEqual(await run(current, next.approval), { status: "recommended", matches: [], pence: 1 })
  assert.equal(sent[1].input, next.input)
  assert.equal(sent[1].instructions, next.instructions)
  assert.equal((await run(current, next.approval)).status, "duplicate")

  // Withdrawal after admission must withhold the answer and settle the charge.
  const before = await preview(current)
  const [{ associationId }] = await listProjectClientLinks(pool, scope)
  duringCall = async () => assert(await unlinkProjectClient(pool, scope, clientId, randomUUID(), associationId))
  assert.deepEqual(await run(current, before.approval), { status: "withheld", pence: 1 })
  assert.equal((await run(current)).status, "changed")
  assert.equal(sent.length, 3)
  const ledger = await readAiPolicy(pool, scope)
  assert.equal(ledger.spentPence, 3)
  assert.equal(ledger.reservedPence, 0)
} finally {
  transport.mock.restore()
  await pool.end()
}
