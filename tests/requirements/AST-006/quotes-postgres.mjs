// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mock } from "node:test"
import { Pool } from "pg"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { createContract, saveContract } from "../../../src/server/contracts.ts"
import { openDocumentConversations } from "../../../src/server/document-conversations.ts"
import { runModelQuestion } from "../../../src/server/model-chat.ts"
import { listOrganisations } from "../../../src/server/organisations.ts"
import { createProject } from "../../../src/server/projects.ts"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const bodies = []
let duringCall
const transport = mock.method(globalThis, "fetch", async (url, options) => {
  assert.equal(url, "https://api.openai.com/v1/responses")
  bodies.push(options.body)
  await duringCall?.()
  return Response.json({
    model: JSON.parse(options.body).model, status: "completed", usage: { input_tokens: 30, output_tokens: 20 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: "Check the periods together." }] }],
  })
})
try {
  const [org] = await listOrganisations(pool, actorId)
  const owner = { actorId, organisationId: org.id, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, owner, owner.projectId, "Print"))
  assert(await createContract(pool, owner, "Printed goods"))
  const paragraph = text => ({ type: "paragraph", content: [{ type: "text", text }] })
  const first = paragraph("five days, five days. 🔵 Private.")
  first.content.push({ type: "reference", attrs: { target: "payment" } })
  const clauses = {
    services: { type: "doc", content: [first, paragraph("Secret terms.")] },
    payment: { type: "doc", content: [paragraph("Ten days from delivery.")] },
  }
  const save = base => saveContract(pool, owner, {
    base, requestId: randomUUID(), draft: { order: ["services", "payment"], clauses },
  })
  assert.equal((await save(1)).status, "saved")
  const grant = {
    enabled: true, provider: "openai", purposes: ["chat", "drafting"], projectIds: [owner.projectId],
    fields: ["question", "clause", "history", "document"], maxBytes: 8192, retentionDays: 30, monthlyPence: 500, runPence: 50,
  }
  assert(await saveAiPolicy(pool, owner, 0, grant))
  const reopen = async () => (await openDocumentConversations(pool, owner))[0]
  const range = (from, to, clause = "services") => ({ clause, from, to })
  const quotes = [range(1, 10), range(1, 9, "payment"), range(12, 21)]
  const input = { conversation: (await reopen()).id, purpose: "chat", revision: 2, field: "clause", quotes, question: "Do these align?" }
  const ask = (changes, approval) => runModelQuestion(pool, owner, "synthetic-key", { ...input, ...changes }, approval)
  const preview = await ask()
  assert.equal(preview.status, "preview")
  assert.deepEqual(JSON.parse(preview.input), { question: input.question, quotes: [
    { clause: "1", text: "five days" }, { clause: "2", text: "Ten days" }, { clause: "1", text: "five days" },
  ] })
  const many = Array.from({ length: 9 }, (_, i) => range(1, 2 + i))
  assert.equal((await ask({ quotes: many.slice(0, 8) })).status, "preview")
  const symbol = first.content[0].text.indexOf("🔵") + 1
  const ref = first.content[0].text.length + 1
  for (const bad of [[], many, new Array(2), null, "invalid", [null], [quotes[0], quotes[0]],
    [range(1, 501 + 1)], [range(0, 1)], [range(1, 2, "acceptance")], [range(1, 2, "other")],
    [range(1, 2), range(9, 2)], [range(symbol, symbol + 1)], [range(ref - 1, ref + 1)], [range(1, ref + 5)],
    [{ ...quotes[0], text: "forged" }], [{ ...quotes[0], revision: 1 }]]) {
    assert.equal((await ask({ quotes: bad })).status, "denied")
  }
  for (const change of [{ field: "document" }, { field: "question" }, { clause: "services" }, { includeHistory: true },
    { purpose: "drafting", agent: true }, { conversation: randomUUID() }]) {
    assert.equal((await ask(change)).status, "denied")
  }
  // Both requests have identical text, even in the same order, but different locations.
  const swapped = { quotes: [quotes[2], quotes[1], quotes[0]] }
  assert.equal((await ask(swapped)).input, preview.input)
  assert.equal((await ask(swapped, preview.approval)).status, "expired")
  assert.equal((await save(2)).status, "saved")
  assert.equal((await ask({}, preview.approval)).status, "expired")
  assert.equal(bodies.length, 0)
  assert.equal((await reopen()).messages.length, 0)
  assert.equal((await readAiPolicy(pool, owner)).reservedPence, 0)
  assert.equal((await ask()).status, "expired")
  const historical = await ask({ quoteHead: 3 })
  assert.equal(historical.status, "preview")
  const outcome = await ask({ quoteHead: 3 }, historical.approval)
  assert.equal(outcome.status, "answered")
  assert.equal(JSON.parse(bodies[0]).input, historical.input)
  assert.equal(Buffer.byteLength(bodies[0]), historical.bytes)
  const reply = (await reopen()).messages.at(-1)
  assert.deepEqual(reply.passages.map(({ clause, range, revision }) => ({ clause, ...range, revision })),
    quotes.map(item => ({ ...item, revision: 2 })))
  assert.deepEqual(reply.usage.fields, ["question", "clause"])
  assert.equal(reply.usage.historyCount, 0)
  const pending = await ask({ quoteHead: 3 })
  duringCall = async () => assert(await saveAiPolicy(pool, owner, 1, { ...grant, fields: ["question", "history"] }))
  assert.equal((await ask({ quoteHead: 3 }, pending.approval)).status, "withheld")
  assert.equal((await ask()).status, "denied")
  assert.equal(bodies.length, 2)
  assert.equal((await reopen()).messages.length, 2)
  assert.equal((await readAiPolicy(pool, owner)).reservedPence, 0)
} finally {
  transport.mock.restore()
  await pool.end()
}
