// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { aiPurposes, defaultAiRoutes, disabledAiPolicy, parseAiPolicy, supportedAiRoutes } from "../../../src/lib/ai-policy.ts"
import { depthFor, modelFor } from "../../../src/lib/model-chat.ts"
import { modelCatalogue } from "../../../src/server/model-catalogue.ts"
import { saveAiPolicy } from "../../../src/server/ai-policy.ts"

const sol = "gpt-6.2-sol"
const astra = "gpt-6.3-astra"
const grant = {
  ...disabledAiPolicy(), enabled: true, provider: "openai", purposes: ["chat", "drafting", "review"],
  fields: ["question", "clause"], projectIds: [randomUUID()],
}

test("MDL-002 existing grants keep their original routes and exclude conversation history", () => {
  const parsed = parseAiPolicy(grant)
  assert.deepEqual(parsed, grant)
  assert.deepEqual(parseAiPolicy(disabledAiPolicy()), disabledAiPolicy())
  for (const task of aiPurposes) {
    assert.equal(modelFor(task, parsed.routes), task === "review" ? astra : sol)
    assert.equal(depthFor(task, parsed.routes), "auto")
    assert.equal(modelFor(task, defaultAiRoutes), modelFor(task, parsed.routes))
  }
  const history = parseAiPolicy({ ...grant, fields: ["question", "history"] })
  assert.deepEqual(history.fields, ["question", "history"])
  assert.equal(parseAiPolicy({ ...grant, fields: ["history"] }), null)
})

test("MDL-002 an explicit model stays fixed when the default changes and each task can resume inheritance", () => {
  for (const chosen of aiPurposes) {
    const pinned = parseAiPolicy({ ...grant, routes: { defaultModel: sol, overrides: { [chosen]: sol } } })
    const saved = parseAiPolicy({ ...pinned, routes: { ...pinned.routes, defaultModel: astra } })
    assert.deepEqual(saved.purposes, grant.purposes)
    for (const task of aiPurposes) assert.equal(modelFor(task, saved.routes), task === chosen ? sol : astra)
    const inherited = parseAiPolicy({ ...saved, routes: { defaultModel: astra, overrides: {} } })
    assert.equal(modelFor(chosen, inherited.routes), astra)
  }
})

test("MDL-002 reject unknown tasks, unpriced models, invalid depths and duplicate choices", () => {
  for (const routes of [
    null, [], {}, { defaultModel: sol }, { defaultModel: "retired-model", overrides: {} },
    { defaultModel: sol, overrides: [] }, { defaultModel: sol, overrides: { mcp: sol } },
    { defaultModel: sol, overrides: { drafting: "inherit" } }, { defaultModel: astra, overrides: { review: null } },
    { ...defaultAiRoutes, endpoint: "https://unapproved.example.test" },
    { ...defaultAiRoutes, choices: [sol, sol] }, { ...defaultAiRoutes, choices: ["compatible-test"] },
    { ...defaultAiRoutes, defaultDepth: "max" }, { ...defaultAiRoutes, depths: { chat: "inherit" } },
    { ...defaultAiRoutes, depths: { extra: "low" } }, { ...defaultAiRoutes, depths: [] },
  ]) {
    assert.equal(parseAiPolicy({ ...grant, routes }), null, JSON.stringify(routes))
  }
  assert.equal(parseAiPolicy({ ...grant, provider: "ollama", routes: defaultAiRoutes }), null)
  assert.equal(parseAiPolicy({ ...disabledAiPolicy(), routes: defaultAiRoutes }), null)
})

test("MDL-002 compatible destinations need explicit approval, supported task depths and unchanged terms", async t => {
  const previous = process.env.CROSSCLAUSE_CHAT_MODELS
  t.after(() => {
    if (previous === undefined) delete process.env.CROSSCLAUSE_CHAT_MODELS
    else process.env.CROSSCLAUSE_CHAT_MODELS = previous
  })
  const profile = {
    provider: "Studio", model: "review-1", endpoint: "https://studio.example.test/v1/chat/completions",
    keyRef: "CROSSCLAUSE_CHAT_KEY_STUDIO", reasoning: false, inputCents: 75, outputCents: 300, retentionDays: 10,
  }
  process.env.CROSSCLAUSE_CHAT_MODELS = JSON.stringify([profile])
  const catalogue = modelCatalogue()
  const id = catalogue.find(model => model.provider === "Studio").id
  const routes = { defaultModel: sol, overrides: { review: id }, choices: [id, astra], defaultDepth: "high" }
  assert.equal(parseAiPolicy({ ...grant, routes: { ...routes, choices: [astra] } }), null)
  assert.equal(parseAiPolicy({ ...grant, routes: { defaultModel: id, overrides: {} } }), null)
  const only = { ...grant, provider: "compatible", routes: { defaultModel: id, overrides: {}, choices: [id] } }
  assert.deepEqual(parseAiPolicy(only), only)
  for (const change of [{ defaultModel: sol }, { overrides: { chat: sol } }, { choices: [id, sol] }]) {
    assert.equal(parseAiPolicy({ ...only, routes: { ...only.routes, ...change } }), null)
  }

  const pool = { connect: () => assert.fail("An unsupported route reached storage") }
  const scope = { actorId: randomUUID(), organisationId: randomUUID() }
  assert.equal(await saveAiPolicy(pool, scope, 0, { ...grant, routes }), false)
  const approved = parseAiPolicy({ ...grant, routes: { ...routes, depths: { review: "auto", drafting: "low" } } })
  assert.equal(supportedAiRoutes(approved, catalogue), true)
  assert.equal(modelFor("review", approved.routes), id)
  assert.equal(depthFor("review", approved.routes), "auto")
  assert.equal(depthFor("drafting", approved.routes), "low")
  assert.equal(depthFor("chat", approved.routes), "high")
  for (const changed of [
    { endpoint: "https://other.example.test/v1/chat/completions" }, { inputCents: 76 }, { reasoning: true }, { retentionDays: 20 },
  ]) {
    process.env.CROSSCLAUSE_CHAT_MODELS = JSON.stringify([{ ...profile, ...changed }])
    assert.deepEqual(parseAiPolicy(approved), approved)
    assert.equal(await saveAiPolicy(pool, scope, 0, approved), false)
  }
})
