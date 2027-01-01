// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mock } from "node:test"
import { Pool } from "pg"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { createContract, saveContract } from "../../../src/server/contracts.ts"
import { answerDocumentConversation, openDocumentConversations } from "../../../src/server/document-conversations.ts"
import { runModelQuestion } from "../../../src/server/model-chat.ts"
import { listOrganisations } from "../../../src/server/organisations.ts"
import { createProject } from "../../../src/server/projects.ts"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const bodies = []
const transport = mock.method(globalThis, "fetch", async (url, { body }) => {
  assert.equal(url, "https://api.openai.com/v1/responses")
  bodies.push(body)
  return Response.json({
    model: JSON.parse(body).model, status: "completed", usage: { input_tokens: 30, output_tokens: 20 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: "Synthetic reply" }] }],
  })
})
try {
  const [org] = await listOrganisations(pool, actorId)
  const scope = { actorId, organisationId: org.id, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Print"))
  assert(await createContract(pool, scope, "Terms"))
  const paragraph = text => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] })
  const order = ["services", "acceptance", "payment", "confidentiality"]
  const clauses = { services: paragraph("Supply in two days."), acceptance: paragraph("Accept in five days."),
    payment: paragraph("Pay in ten days."), confidentiality: paragraph("Keep this private.") }
  const save = base => saveContract(pool, scope, { base, requestId: randomUUID(), draft: { order, clauses } })
  assert.equal((await save(1)).status, "saved")
  const reopen = async () => (await openDocumentConversations(pool, scope))[0]
  const { id: conversation } = await reopen()
  const selected = ["payment", "services", "acceptance"]
  const source = { conversation, revision: 2, quoteHead: 2, clauses: selected }
  const local = { ...source, id: randomUUID(), text: "Сравни эти пункты" }
  const ask = (changes = {}) => answerDocumentConversation(pool, scope, { ...local, ...changes })
  const [first, retry] = await Promise.all([ask(), ask()])
  assert(first)
  assert.deepEqual(first, retry)
  const answer = first.messages.at(-1)
  assert.equal(first.messages.length, 2)
  assert.deepEqual(answer.passages.map(p => p.clause), selected)
  assert.match(answer.text, /различается[\s\S]*Pay in ten days\.[\s\S]*Supply in two days\.[\s\S]*Accept in five days\./)
  assert.doesNotMatch(answer.text, /private/)
  assert.equal(await ask({ clauses: selected.toReversed() }), null)
  assert.equal(await ask({ clauses: undefined, quoteHead: undefined }), null)
  const plain = { id: randomUUID(), text: "Show clause 1", clauses: undefined, quoteHead: undefined }
  assert(await ask(plain))
  assert.equal(await ask({ id: plain.id, text: plain.text }), null)
  const before = await reopen()

  const grant = {
    enabled: true, provider: "openai", purposes: ["chat", "drafting"], projectIds: [scope.projectId],
    fields: ["question", "clause", "history"], maxBytes: 8192, retentionDays: 30, monthlyPence: 500, runPence: 50,
  }
  const model = { ...source, field: "clause", purpose: "chat", question: "Compare the clauses" }
  const preview = (changes = {}, approval) => runModelQuestion(pool, scope, "synthetic-key", { ...model, ...changes }, approval)
  assert(await saveAiPolicy(pool, scope, 0, { ...grant, fields: ["question", "document"] }))
  assert.equal((await preview()).status, "denied")
  assert(await saveAiPolicy(pool, scope, 1, grant))
  const invalid = [[], [selected[0]], new Array(2), null, "invalid", [...selected, selected[0]], [null, selected[0]],
    ["payment", "unknown"], ["payment", "definitions"], Array.from({ length: 9 }, () => "clause-" + randomUUID()),
    [selected[0], { clause: "services", text: "supplied" }]]
  for (const change of [...invalid.map(clauses => ({ clauses })), { clause: "payment" }, { quoteHead: undefined },
    { quotes: [{ clause: "payment", from: 1, to: 4 }] }, { conversation: randomUUID() }]) {
    assert.equal(await ask({ id: randomUUID(), ...change }), null)
    assert.equal((await preview(change)).status, "denied")
  }
  for (const change of [{ field: "question" }, { field: "document" }, { includeHistory: true }, { agent: true, purpose: "drafting" },
    { clauses: order }]) assert.equal((await preview(change)).status, "denied")
  const plan = await preview()
  assert.equal(plan.status, "preview")
  assert.deepEqual(JSON.parse(plan.input), { question: model.question, agreement: [
    { clause: "3", heading: "Fees and payment", text: "Pay in ten days." },
    { clause: "1", heading: "Scope of services", text: "Supply in two days." },
    { clause: "2", heading: "Delivery and acceptance", text: "Accept in five days." },
  ] })
  for (const ids of [selected.slice(1), selected.toReversed()]) {
    assert.equal((await preview({ clauses: ids }, plan.approval)).status, "expired")
  }
  clauses.services = paragraph("New wording.")
  assert.equal((await save(2)).status, "saved")
  assert.equal(await ask({ id: randomUUID() }), null)
  assert.equal((await preview({}, plan.approval)).status, "expired")
  assert.equal((await preview()).status, "expired")
  assert.deepEqual(await reopen(), before)
  assert.equal(bodies.length, 0)
  const costs = await readAiPolicy(pool, scope)
  assert.equal(costs.reservedPence + costs.spentPence, 0)
  const old = { quoteHead: 3 }
  const confirmed = await preview(old)
  assert.equal(confirmed.input, plan.input)
  const sent = await preview(old, confirmed.approval)
  assert.equal(sent.status, "answered")
  assert.deepEqual(sent.conversation.messages.at(-1).passages.map(p => [p.revision, p.clause]), selected.map(id => [2, id]))
  assert.equal(JSON.parse(bodies[0]).input, confirmed.input)
  assert.equal(Buffer.byteLength(bodies[0]), confirmed.bytes)
  assert.equal((await preview(old, confirmed.approval)).status, "duplicate")
  assert.equal(bodies.length, 1)

  assert(await saveAiPolicy(pool, scope, 2, { ...grant, fields: [...grant.fields, "document"] }))
  const all = { revision: 3, quoteHead: 3, clauses: order }
  assert.equal((await preview({ ...all, revision: 2 })).status, "expired")
  assert.equal(bodies.length, 1)
  const whole = await preview(all)
  assert.equal(whole.wholeSelection, true)
  const complete = await preview(all, whole.approval)
  assert.deepEqual(complete.conversation.messages.at(-1).usage.fields, ["question", "clause", "document"])
  assert(await saveAiPolicy(pool, scope, 3, grant))
  const follow = await preview({ revision: 3, field: "question", clauses: undefined, quoteHead: undefined, includeHistory: true })
  assert.equal(follow.historyCount, 1, "exclude the whole selection after the document grant is removed")
  assert.equal(bodies.length, 2)

  for (let i = 0; i < 4; i++) order.push("clause-" + randomUUID())
  for (const id of order) clauses[id] = { ...paragraph("🔵".repeat(900)), attrs: { title: "П".repeat(96) } }
  assert.equal((await save(3)).status, "saved")
  const long = await ask({ id: randomUUID(), revision: 4, quoteHead: 4, clauses: order, text: "Compare these clauses" })
  const result = long.messages.at(-1)
  assert.match(result.text, /shortened/i)
  assert(Array.from(result.text).length <= 4000)
  assert.deepEqual(result.passages.map(p => p.clause), order)
} finally {
  transport.mock.restore()
  await pool.end()
}
