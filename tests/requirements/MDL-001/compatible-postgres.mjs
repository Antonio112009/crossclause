// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mock } from "node:test"
import { Pool } from "pg"
import { modelCatalogue } from "../../../src/server/model-catalogue.ts"
import { modelChatOptions, runModelQuestion } from "../../../src/server/model-chat.ts"
import { readAiUsage } from "../../../src/server/ai-usage.ts"
import { saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { createContract } from "../../../src/server/contracts.ts"
import { openDocumentConversations } from "../../../src/server/document-conversations.ts"
import { listOrganisations } from "../../../src/server/organisations.ts"
import { createProject } from "../../../src/server/projects.ts"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const profile = {
  provider: "Test server", model: "review/standard:2", reasoning: true,
  endpoint: "https://example.test/v1/chat/completions", keyRef: "CROSSCLAUSE_CHAT_KEY_FIXTURE",
  inputCents: 100, outputCents: 2000, retentionDays: 3,
}
const requests = []
const transport = mock.method(globalThis, "fetch", async (url, init) => {
  requests.push(new Request(url, init))
  return Response.json({
    model: profile.model, choices: [{ finish_reason: "stop", message: { role: "assistant", content: "Compatible reply" } }],
    usage: { prompt_tokens: 100, prompt_tokens_details: { cached_tokens: 25 }, completion_tokens: 1000 },
  })
})
try {
  for (const invalid of [
    { keyRef: "CROSSCLAUSE_OPENAI_API_KEY" }, { inputCents: null }, { outputCents: -1 }, { retentionDays: undefined },
    { endpoint: "http://example.test/chat/completions" }, { endpoint: "https://a:b@example.test/chat/completions" },
    { endpoint: "https://example.test/chat/completions?key=unsafe" }, { provider: "OpenAI" },
  ]) {
    process.env.CROSSCLAUSE_CHAT_MODELS = JSON.stringify([{ ...profile, ...invalid }])
    assert.equal(modelCatalogue().length, 2)
  }
  const fixed = { ...profile, model: "fixed", reasoning: false }
  process.env.CROSSCLAUSE_CHAT_MODELS = JSON.stringify([profile, fixed])
  const [sol, astra, custom, limited] = modelCatalogue()
  assert.doesNotMatch(JSON.stringify(custom), /KEY_FIXTURE|synthetic-compatible-key/)
  const [organisation] = await listOrganisations(pool, actorId)
  const scope = { actorId, organisationId: organisation.id, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Providers"))
  assert(await createContract(pool, scope, "Test agreement"))
  const [session] = await openDocumentConversations(pool, scope)
  const grant = {
    enabled: true, provider: "openai", purposes: ["chat"], projectIds: [scope.projectId],
    fields: ["question", "history"], maxBytes: 8192, retentionDays: 30, monthlyPence: 1000, runPence: 50,
  }
  const ask = (input, approval) => runModelQuestion(pool, scope, "synthetic-secret", input, approval)
  const input = { conversation: session.id, purpose: "chat", question: "Explain a delivery deadline", field: "question", revision: 1 }
  const other = { ...input, route: custom.id, depth: "high" }
  assert(await saveAiPolicy(pool, scope, 0, grant))
  assert.equal((await ask(other)).status, "denied")
  const routes = { defaultModel: sol.id, overrides: {}, choices: [custom.id, limited.id], defaultDepth: "medium" }
  assert(await saveAiPolicy(pool, scope, 1, { ...grant, routes }))
  const options = await modelChatOptions(pool, scope)
  assert.deepEqual(options.models.map(model => model.id), [sol.id, custom.id, limited.id])
  assert.doesNotMatch(JSON.stringify(options), /KEY_FIXTURE|synthetic-compatible-key/)
  for (const change of [{ route: astra.id }, { route: limited.id }, { depth: "infinite" }, { endpoint: profile.endpoint }]) {
    assert.equal((await ask({ ...other, ...change })).status, "denied")
  }
  const followUp = { ...other, question: "Explain it", includeHistory: true }
  const missing = { status: "denied", needsReference: true }
  assert.deepEqual(await ask(followUp), missing)
  const preview = await ask(other)
  assert.equal(preview.depth, "high")
  assert.equal(preview.model, profile.model)
  assert.equal(preview.origin, "https://example.test")
  assert.equal((await ask(input)).depth, "medium")
  assert.equal((await ask(input, preview.approval)).status, "expired")
  assert.equal((await ask({ ...other, depth: "low" }, preview.approval)).status, "expired")
  assert.equal(requests.length, 0)
  const result = await ask(other, preview.approval)
  assert.equal(result.status, "answered")
  const reply = result.conversation.messages.at(-1)
  assert.deepEqual([reply.usage.provider, reply.usage.depth, reply.usage.cachedTokens, reply.usage.pence],
    [profile.provider, "high", 25, 3])
  const [request] = requests
  assert.equal(request.url, profile.endpoint)
  assert.equal(request.headers.get("authorization"), "Bearer synthetic-compatible-key")
  assert.equal(request.redirect, "error")
  assert.deepEqual(await request.json(), {
    model: profile.model, messages: [{ role: "system", content: preview.instructions }, { role: "user", content: preview.input }],
    stream: false, store: false, max_completion_tokens: 2048, reasoning_effort: "high",
  })
  assert.equal((await ask({ ...input, includeHistory: true })).historyCount, 0)
  assert.equal((await ask({ ...other, includeHistory: true })).historyCount, 1)
  assert.deepEqual(await ask({ ...input, question: followUp.question, includeHistory: true }), missing)
  assert.equal((await ask(followUp)).historyCount, 1)
  assert.equal(requests.length, 1)
  const [run] = (await readAiUsage(pool, scope)).runs
  assert.deepEqual([run.providerLabel, run.requestedModel, run.returnedModel, run.reasoningDepth, run.spentPence],
    [profile.provider, profile.model, profile.model, "high", 3])
  const next = await ask(other)
  process.env.CROSSCLAUSE_CHAT_MODELS = JSON.stringify([{ ...profile, inputCents: 2 }])
  assert.equal((await ask(other, next.approval)).status, "unavailable")
  assert.equal(requests.length, 1)
  delete process.env.CROSSCLAUSE_OPENAI_API_KEY
  process.env.CROSSCLAUSE_CHAT_MODELS = JSON.stringify([fixed])
  assert(await saveAiPolicy(pool, scope, 2, { ...grant, provider: "compatible", retentionDays: 3,
    routes: { defaultModel: limited.id, overrides: {}, choices: [limited.id] } }))
  assert.deepEqual((await modelChatOptions(pool, scope)).models, [limited])
  assert.equal((await ask(input)).model, fixed.model)
  assert.equal((await ask({ ...input, route: sol.id })).status, "denied")
} finally {
  transport.mock.restore()
  await pool.end()
}
