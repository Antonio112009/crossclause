// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mock } from "node:test"
import { Pool } from "pg"
import { runContractTest } from "../../../src/server/contract-tests.ts"
import { createContract, saveContract } from "../../../src/server/contracts.ts"
import { saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { listOrganisations } from "../../../src/server/organisations.ts"
import { createProject } from "../../../src/server/projects.ts"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const ref = ({ id, version }) => ({ id, version })
const old = "Claims must be made within 14 days."
const latest = "Claims must be made within 45 days."
const statement = { kind: "hypothetical", text: "Insurance is unavailable.", source: "Private minute" }
const input = { ...statement, clientId: null }
const answer = { summary: "More time to claim.", findings: [{
  change: "weaker", company: "Our exposure lasts longer.", client: "The client may wait longer.",
  reason: "The claim window has increased.", next: "Check available cover.",
  evidence: [{ key: "C1", side: "before", quote: old }, { key: "C1", side: "after", quote: latest }],
}] }
const calls = []
let duringCall
const transport = mock.method(globalThis, "fetch", async (url, options) => {
  calls.push(JSON.parse(await new Request(url, options).text()))
  await duringCall?.()
  return Response.json({ status: "completed", model: "gpt-6.3-astra", usage: { input_tokens: 120, output_tokens: 120 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify(answer) }] }] })
})

try {
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const scope = { organisationId, actorId, projectId: randomUUID(), contractId: randomUUID() }
  const run = operation => runContractTest(pool, scope, "synthetic-secret", operation)
  assert(await createProject(pool, scope, scope.projectId, "Studio"))
  assert(await createContract(pool, scope, "Terms"))
  assert(await saveAiPolicy(pool, scope, 0, { enabled: true, provider: "openai", purposes: ["review"],
    fields: ["question", "document", "deal"], projectIds: [scope.projectId], maxBytes: 16384,
    retentionDays: 30, monthlyPence: 1000, runPence: 100 }))
  async function save(base, text) {
    const draft = { order: ["services"], clauses: { services: { type: "doc", content: [
      { type: "paragraph", content: [{ type: "text", text }] },
    ] } } }
    assert.equal((await saveContract(pool, scope, { base, requestId: randomUUID(), draft })).revision, base + 1)
  }
  await save(1, old)
  await save(2, latest)
  const remembered = await run({ action: "remember", fact: input })
  const memory = ref(remembered.facts[0])
  await run({ action: "remember", fact: { ...input, text: "Unrelated payroll details." } })
  const definition = { title: "Claim period", baseline: 2, role: "supplier", expectation: "Limit exposure.",
    clause: "services", facts: [{ party: "company", ...statement, memory }] }
  const test = ref((await run({ action: "save", revision: 3, definition })).test)
  const request = { action: "review", test, revision: 3, locale: "en-GB", route: "gpt-6.3-astra", depth: "auto" }
  const history = async () => (await run({ action: "history", test: request.test })).runs
  const impact = async () => (await run({ action: "impact", revision: request.revision })).tests[0]
  const compare = async () => (await run({ action: "compare", revision: request.revision, test: request.test })).comparison
  const record = async () => run({ action: "record", revision: request.revision, test: request.test, stamp: (await compare()).stamp })
  const preview = await run(request)
  assert.equal(preview.status, "preview")
  assert(preview.input.includes(statement.text))
  for (const hidden of [memory.id, statement.source, "payroll"]) assert(!preview.input.includes(hidden))
  assert.deepEqual(await history(), [])
  assert.deepEqual((await impact()).reasons, ["wording"])
  const send = plan => run({ ...request, approval: plan.approval })
  assert.equal((await send(preview)).status, "reviewed")
  assert.equal((await send(preview)).status, "duplicate")
  assert.equal(calls.length, 1)
  const [first] = await history()
  assert.deepEqual(first.definition, definition)
  assert.equal(first.evaluation.assessment.conditional, true)
  assert.deepEqual(first.evaluation.citations.map(c => c.revision), [2, 3])
  assert.deepEqual((await impact()).reasons, [])
  assert((await impact()).checked.ai)

  await save(3, "Claims must be made within 90 days.")
  request.revision++
  assert.deepEqual((await impact()).reasons, ["wording"])
  assert.equal((await record()).status, "recorded")
  assert.deepEqual((await impact()).reasons, ["ai"])
  const replay = await run({ action: "replay", test, id: first.id })
  assert.equal(replay.snapshot.after[0].text, latest)
  const plan = await run(request)
  const changed = { ...input, kind: "confirmed", text: "Coverage starts in June." }
  const correction = await run({ action: "remember", ref: memory, fact: changed })
  assert.equal((await send(plan)).status, "memoryChanged")
  assert.equal((await run(request)).status, "memoryChanged")
  assert.equal((await record()).status, "memoryChanged")
  assert((await impact()).reasons.includes("memory"))
  assert.equal(calls.length, 1)
  assert.deepEqual((await history()).at(-1), first)
  const corrected = ref(correction.facts.find(f => f.id === memory.id))
  const updated = { ...definition, facts: [{ ...definition.facts[0], kind: changed.kind, text: changed.text, memory: corrected }] }
  request.test = ref((await run({ action: "save", revision: 4, definition: updated, test })).test)
  assert((await impact()).reasons.includes("inputs"))
  await save(4, latest)
  request.revision++
  duringCall = async () => assert.equal((await run({ action: "forget", ref: corrected })).status, "memory")
  assert.equal((await send(await run(request))).status, "withheld")
  assert.equal(calls.length, 2)
  assert.equal((await history()).length, 2)
  assert.equal((await run({ action: "clearHistory", test })).status, "stale")
  assert.deepEqual(await run({ action: "clearHistory", test: request.test }), { status: "history", runs: [] })
  assert.deepEqual(await history(), [])
  assert.deepEqual(await run({ action: "replay", test: request.test, id: first.id }), { status: "incomplete" })
} finally {
  transport.mock.restore()
  await pool.end()
}
