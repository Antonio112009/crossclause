// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mock } from "node:test"
import { Pool } from "pg"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { changeContractDraftingBrief, createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { openDocumentConversations } from "../../../src/server/document-conversations.ts"
import { runModelQuestion } from "../../../src/server/model-chat.ts"
import { createOrganisation, listOrganisations } from "../../../src/server/organisations.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const secret = "synthetic-confirmation-secret"
const sol = "gpt-6.2-sol"
const astra = "gpt-6.3-astra"
const answer = model => ({
  model, status: "completed", usage: { input_tokens: 80, output_tokens: 1000 },
  output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: "Synthetic answer" }] }],
})
let respond
const requests = []
const transport = mock.method(globalThis, "fetch", async (url, options) => {
  requests.push(new Request(url, options))
  return respond()
})

try {
  const [organisation] = await listOrganisations(pool, actorId)
  const scope = { actorId, organisationId: organisation.id, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Routing"))
  assert(await createContract(pool, scope, "Synthetic terms"))
  const paragraph = text => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] })
  const draft = { order: ["services", "payment"], clauses: {
    services: paragraph("Delivery within five days."), payment: paragraph("Payment on acceptance."),
  } }
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")
  assert.equal((await changeContractDraftingBrief(pool, scope, {
    requestId: randomUUID(), base: 2, brief: { agreedTerms: "Private negotiation notes" },
  })).status, "saved")
  const grant = {
    enabled: true, provider: "openai", purposes: ["chat", "drafting", "translation", "review"], projectIds: [scope.projectId],
    fields: ["question", "clause", "document"], maxBytes: 8192, retentionDays: 30, monthlyPence: 1000, runPence: 50,
  }
  const ask = (input, approval, target = scope) => runModelQuestion(pool, target, secret, input, approval)
  const question = "Когда поставка?"
  const [session] = await openDocumentConversations(pool, scope)
  const chat = { conversation: session.id, revision: 3, question: "  " + question + "  ", purpose: "chat", field: "question" }
  assert.deepEqual(await ask(chat), { status: "denied" })
  assert(await saveAiPolicy(pool, scope, 0, { ...grant, retentionDays: 29 }))
  assert.deepEqual(await ask(chat), { status: "retention" })
  assert(await saveAiPolicy(pool, scope, 1, grant))
  const preview = await ask(chat)
  assert.equal(preview.status, "preview")
  const other = { ...scope, organisationId: randomUUID(), projectId: randomUUID() }
  assert(await createOrganisation(pool, other, "Other company"))
  assert(await createProject(pool, other, other.projectId, "Separate project"))
  assert(await saveAiPolicy(pool, other, 0, { ...grant, projectIds: [other.projectId] }))
  assert.deepEqual(await ask(chat, preview.approval, other), { status: "denied" })
  assert.deepEqual(await ask({ ...chat, field: "document" }, undefined, other), { status: "denied" })
  assert.deepEqual(await ask({ ...chat, model: astra }), { status: "denied" })
  for (const change of [{ question: "Different question" }, { field: "document" }, { revision: 2 }, { purpose: "review" }]) {
    assert.deepEqual(await ask({ ...chat, ...change }, preview.approval), { status: "expired" })
  }
  process.env.CROSSCLAUSE_OPENAI_PENCE_PER_USD = "0"
  assert.deepEqual(await ask(chat, preview.approval), { status: "unavailable" })
  process.env.CROSSCLAUSE_OPENAI_PENCE_PER_USD = "101"
  assert.deepEqual(await ask(chat, preview.approval), { status: "expired" })
  process.env.CROSSCLAUSE_OPENAI_PENCE_PER_USD = "100"
  const clock = mock.method(Date, "now", () => Number(preview.approval.split(".")[1]) + 300_001)
  assert.deepEqual(await ask(chat, preview.approval), { status: "expired" })
  clock.mock.restore()
  assert(await saveAiPolicy(pool, scope, 2, { ...grant, maxBytes: 8191 }))
  assert.deepEqual(await ask(chat, preview.approval), { status: "expired" })
  assert.equal((await readAiPolicy(pool, scope)).reservedPence, 0)
  assert.equal(requests.length, 0)

  const clause = "1. Scope of services\nDelivery within five days."
  const document = clause + "\n\n2. Fees and payment\nPayment on acceptance."
  let sent = 0
  let spent = 0
  for (const [input, model, content, pence] of [
    [chat, sol, { question }, 2],
    [{ ...chat, purpose: "drafting", field: "clause", clause: "services" }, sol, { question, agreement: clause }, 2],
    [{ ...chat, purpose: "translation" }, sol, { question }, 2],
    [{ ...chat, purpose: "review", field: "document" }, astra, { question, agreement: document }, 5],
  ]) {
    const plan = await ask(input)
    assert.equal(plan.model, model)
    assert.deepEqual(JSON.parse(plan.input), content)
    assert.equal(requests.length, sent)
    respond = () => Response.json(answer(model))
    const result = await ask(input, plan.approval)
    assert.equal(result.status, "answered")
    const reply = result.conversation.messages.at(-1)
    assert.equal(reply.text, "Synthetic answer")
    assert.deepEqual([reply.usage.model, reply.usage.pence, reply.usage.inputTokens, reply.usage.outputTokens,
      reply.usage.cachedTokens, reply.usage.purpose, reply.usage.revision], [model, pence, 80, 1000, null, input.purpose, 3])
    assert.deepEqual(await ask(input, plan.approval), { status: "duplicate" })
    assert.equal(requests.length, ++sent)
    const request = requests.at(-1)
    assert.equal(request.url, "https://api.openai.com/v1/responses")
    assert.equal(request.method, "POST")
    assert.equal(request.redirect, "error")
    assert(request.headers.get("authorization") === "Bearer synthetic-routing-key")
    const body = await request.text()
    assert.equal(Buffer.byteLength(body), plan.bytes)
    assert.deepEqual(JSON.parse(body), {
      model, input: plan.input, instructions: plan.instructions, store: false, tools: [], max_output_tokens: 2048, service_tier: "default",
    })
    assert.doesNotMatch(body, /Private negotiation notes|synthetic-routing-key|Synthetic answer/)
    spent += pence
  }

  let held = 0
  for (const failure of [
    () => new Response("malformed"),
    () => Response.json({ ...answer(sol), usage: null }),
    () => Response.json({ ...answer(sol), service_tier: "priority" }),
    () => Response.json(answer(astra)),
    () => Response.redirect("https://unapproved.example.test", 307),
  ]) {
    const plan = await ask(chat)
    assert(plan.maxPence > 0)
    respond = failure
    assert.deepEqual(await ask(chat, plan.approval), { status: "uncertain" })
    assert.deepEqual(await ask(chat, plan.approval), { status: "duplicate" })
    assert.equal(requests.length, ++sent)
    assert.equal(requests.at(-1).redirect, "error")
    held += plan.maxPence
    const state = await readAiPolicy(pool, scope)
    assert.deepEqual([state.spentPence, state.reservedPence], [spent, held])
  }
  assert(await saveAiPolicy(pool, scope, 3, { ...grant, fields: ["question"], purposes: ["chat"] }))
  assert.deepEqual(await ask({ ...chat, field: "document" }), { status: "denied" })
  assert.deepEqual(await ask({ ...chat, purpose: "review" }), { status: "denied" })
  assert.equal(requests.length, sent)
  assert.equal((await readContract(pool, scope)).revision, 3)
  const final = await ask(chat)
  respond = async () => {
    assert.equal(await setProjectArchived(pool, scope, 1, true), "saved")
    return Response.json(answer(sol))
  }
  assert.deepEqual(await ask(chat, final.approval), { status: "withheld" })
  assert.equal((await readAiPolicy(pool, scope)).spentPence, spent + 2)
} finally {
  transport.mock.restore()
  await pool.end()
}
