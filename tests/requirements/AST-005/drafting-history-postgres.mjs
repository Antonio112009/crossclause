// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mock } from "node:test"
import { Pool } from "pg"
import { saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { createContract, saveContract } from "../../../src/server/contracts.ts"
import { openDocumentConversations, recordModelTurn } from "../../../src/server/document-conversations.ts"
import { runModelQuestion } from "../../../src/server/model-chat.ts"
import { listOrganisations } from "../../../src/server/organisations.ts"
import { createProject } from "../../../src/server/projects.ts"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const sent = []
let response
const transport = mock.method(globalThis, "fetch", async (_, options) => {
  const { input, model } = JSON.parse(options.body)
  sent.push(input)
  return Response.json({
    model, status: "completed", usage: { input_tokens: 75, output_tokens: 20 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: response }] }],
  })
})

try {
  const [organisation] = await listOrganisations(pool, actorId)
  const scope = { actorId, organisationId: organisation.id, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Printing"))
  assert(await createContract(pool, scope, "Artwork and delivery"))
  const services = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Print in five days." }] }] }
  const draft = { order: ["services"], clauses: { services } }
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")
  assert(await saveAiPolicy(pool, scope, 0, {
    enabled: true, provider: "openai", purposes: ["drafting"], projectIds: [scope.projectId],
    fields: ["question", "document", "history"], maxBytes: 16384, retentionDays: 30, monthlyPence: 1000, runPence: 50,
  }))
  const [session] = await openDocumentConversations(pool, scope)
  const ordinary = { conversation: session.id, revision: 2, purpose: "drafting", field: "question", includeHistory: true }
  const agent = { ...ordinary, field: "document", agent: true }
  const ask = (input, approval) => runModelQuestion(pool, scope, "synthetic-secret", input, approval)
  const send = async (task, question, answer, expected, edits = []) => {
    const input = { ...task, question }
    const preview = await ask(input)
    assert.equal(preview.status, "preview")
    assert.deepEqual(JSON.parse(preview.input).previous ?? [], expected)
    response = task.agent ? JSON.stringify({ summary: answer, edits }) : answer
    const result = await ask(input, preview.approval)
    assert.equal(result.status, "answered")
    assert.equal(sent.at(-1), preview.input)
    const reply = result.conversation.messages.at(-1)
    assert.equal(reply.text, answer)
    if (task.agent) assert.equal(reply.edits.length, edits.length)
    assert.equal(reply.usage.historyCount, expected.length)
    return { question, answer }
  }

  const edit = await send(agent, "Keep our private fallback", "Which deadline applies?", [])
  const bare = { ...ordinary, question: "What about this?" }
  const blocked = await ask(bare)
  assert.equal(blocked.status, "denied", "the only earlier reply was an agent clarification")
  assert.equal(blocked.needsReference, true)
  assert.equal(sent.length, 1)
  const draftReply = await send(ordinary, "Suggest delivery terms", "After receipt of artwork.", [])

  // Older replies may quote the other task even when their own task matches.
  for (const task of [agent, ordinary]) {
    assert(await recordModelTurn(pool, scope, { ...task, question: "Earlier follow-up" }, {
      id: randomUUID(), version: 1, text: "Mixed history", passages: [], edits: task.agent ? [] : undefined,
      usage: { model: "gpt-6.2-sol", provider: "OpenAI", route: "gpt-6.2-sol", depth: "auto", purpose: "drafting",
        field: task.field, fields: ["question", "document", "history"], quoteScopeChecked: true,
        historyCount: 1, inputTokens: 75, outputTokens: 20, cachedTokens: null, pence: 1 },
    }))
  }
  const pending = await ask(bare)
  const agentReplies = [edit]
  const change = { clause: "1", original: "five days", replacement: "ten days",
    reason: "Allow printing time", expectedEffect: "Extend the deadline" }
  agentReplies.push(await send(agent, "Allow ten days", "Longer deadline.", agentReplies, [change]))
  for (let day = 11; day <= 16; day++) {
    agentReplies.push(await send(agent, "Try day " + day, "Is artwork available on day " + day + "?", agentReplies.slice(-6)))
  }
  assert.equal((await ask(bare)).input, pending.input)
  const second = await send(ordinary, bare.question, "Confirm the date.", [draftReply])
  const count = sent.length
  assert.deepEqual(await ask(bare, pending.approval), { status: "expired" })
  assert.equal(sent.length, count)
  const next = await ask({ ...ordinary, question: "Compare these" })
  assert.deepEqual(JSON.parse(next.input).previous, [draftReply, second])
  const [reopened] = await openDocumentConversations(pool, scope)
  assert.equal(reopened.messages.length, (sent.length + 2) * 2)
  assert.equal(reopened.messages.filter(item => item.text === "Mixed history").length, 2)
} finally {
  transport.mock.restore()
  await pool.end()
}
