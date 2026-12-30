// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mock } from "node:test"
import { Pool } from "pg"
import { referenceVariable } from "../../../src/lib/contract-references.ts"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { linkContractClause } from "../../../src/server/contract-references.ts"
import { runContractTest } from "../../../src/server/contract-tests.ts"
import { createContract, saveContract } from "../../../src/server/contracts.ts"
import { runMemoryBatch } from "../../../src/server/memory-batch.ts"
import { listOrganisations } from "../../../src/server/organisations.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const secret = "synthetic batch signing secret"
const calls = []
let malformed, uncertain, during
const transport = mock.method(globalThis, "fetch", async (_url, options) => {
  const request = JSON.parse(options.body)
  calls.push(request)
  if (during) await during()
  if (calls.length === uncertain) throw new Error("No provider receipt")
  const answer = calls.length === malformed ? {} : { summary: "The clause still requires payment.", findings: [{
    change: "unchanged", company: "Payment can be collected.", client: "Payment is due.", reason: "Payment remains due.",
    next: "Check the deadline.", evidence: [{ side: "after", key: "C1", quote: "Payment" }],
  }] }
  return Response.json({ status: "completed", model: request.model, usage: { input_tokens: 100, output_tokens: 100 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify(answer) }] }] })
})
const ref = ({ id, version }) => ({ id, version })
const single = (scope, request) => runContractTest(pool, scope, secret, request)
async function revise(scope, base, link) {
  const content = [{ type: "text", text: "Payment is due on delivery." }]
  if (link) content.push({ type: "textVariable", attrs: referenceVariable(link, "the schedule") })
  const draft = { order: ["payment"], clauses: {
    payment: { type: "doc", content: [{ type: "paragraph", content }] },
  } }
  assert.equal((await saveContract(pool, scope, { base, requestId: randomUUID(), draft })).revision, base + 1)
}

try {
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const owner = { organisationId, actorId }
  async function create(title) {
    const scope = { ...owner, projectId: randomUUID(), contractId: randomUUID() }
    assert(await createProject(pool, scope, scope.projectId, title))
    assert(await createContract(pool, scope, title))
    return scope
  }
  const first = await create("Agreement")
  const second = await create("Terms")
  const schedule = await create("Schedule")
  const link = randomUUID()
  await revise(first, 1)
  await revise(schedule, 1)
  assert(await linkContractClause(pool, second, { ...schedule, id: link, clause: "payment", revision: 2,
    relationship: "obligation", wording: "the schedule" }))
  await revise(second, 1, link)
  const fact = { text: "We pay for delivery.", source: "Private source", kind: "confirmed" }
  const memory = await single(second, { action: "remember", fact: { ...fact, clientId: null } })
  assert.equal(memory.status, "memory")
  const pointer = ref(memory.facts[0])
  async function save(scope, title, linked = false) {
    const result = await single(scope, { action: "save", revision: 2, definition: {
      title, clause: "payment", role: "supplier", expectation: "Prompt payment.", baseline: 2,
      facts: [{ ...fact, party: "company", ...(linked && { memory: pointer }) }],
    } })
    assert.equal(result.status, "saved")
    return { projectId: scope.projectId, contractId: scope.contractId, revision: 2, test: ref(result.test) }
  }
  const a = await save(first, "Confidential label")
  const b = await save(second, "Delivery test", true)
  const c = await save(first, "An additional test")
  const local = { mode: "local", locale: "en-GB", items: [a, b] }
  const ai = { ...local, mode: "ai" }
  const run = (request, scope = owner) => runMemoryBatch(pool, scope, secret, request)
  const confirm = (request, receipt) => run({ ...request, approval: receipt.approval })
  const history = async (scope, item) => (await single(scope, { action: "history", test: item.test })).runs
  for (const invalid of [null, {}, { ...ai, mode: "unknown" }, { ...ai, maxPence: 100 },
    ...[[], [a, a], Array(11).fill(a), [null], [{ ...a, revision: 0 }], [{ ...b, approval: "ignored" }]]
      .map(items => ({ ...local, items }))]) {
    assert.deepEqual(await run(invalid), { status: "blocked", reason: "invalid" })
  }
  assert.equal((await run(ai)).reason, "denied")
  const free = await run(local)
  assert.equal(free.status, "quoted")
  assert.equal(free.maxPence, 0)
  assert.deepEqual(free.quotes.map(q => q.maxPence), [0, 0])
  assert.deepEqual(await history(first, a), [])
  const pair = await Promise.all([confirm(local, free), confirm(local, free)])
  assert.equal(pair.filter(row => row.outcomes?.[0].status === "recorded").length, 1)
  assert.deepEqual(pair.find(row => row.outcomes?.[0].status === "recorded").outcomes[0].changes,
    { added: 0, changed: 0, removed: 0 })
  assert.equal(pair.find(row => row.outcomes?.[0].status === "recorded").outcomes[1].status, "recorded")
  assert.equal((await confirm(local, free)).status, "blocked")
  assert.equal((await history(first, a)).length, 1)
  assert.equal((await history(second, b)).length, 1)
  assert.equal(calls.length, 0)

  const policy = {
    enabled: true, provider: "openai", purposes: ["review"], fields: ["question", "document", "deal"],
    projectIds: [first.projectId, second.projectId, schedule.projectId], maxBytes: 16384, retentionDays: 30,
    monthlyPence: 1000, runPence: 100, routes: { defaultModel: "gpt-6.3-astra", overrides: { review: "gpt-6.2-sol" },
      defaultDepth: "low", depths: { review: "medium" } },
  }
  let version = 0
  const allow = async patch => assert(await saveAiPolicy(pool, owner, version++, { ...policy, ...patch }))
  await allow({ runPence: 0 })
  assert.equal((await run(ai)).reason, "budget")
  await allow()
  const quote = await run(ai)
  assert.equal(quote.status, "quoted")
  assert(Date.parse(quote.expires) > Date.now())
  const [one, two] = quote.quotes
  assert.equal(quote.maxPence, one.maxPence + two.maxPence)
  assert(one.maxPence > 0 && two.maxPence >= one.maxPence)
  for (const { details } of quote.quotes) {
    assert.deepEqual([details.provider, details.model, details.origin, details.retentionDays, details.depth],
      ["OpenAI", "gpt-6.2-sol", "https://api.openai.com", 30, "medium"])
    assert(details.bytes > 0)
    assert(!details.input.includes(fact.source) && !details.input.includes("Confidential label"))
  }
  assert.deepEqual(two.revisions.map(r => [r.side, r.contract, r.revision]), [
    ["before", "Terms", 2], ["before", "Schedule", 2], ["after", "Terms", 2], ["after", "Schedule", 2],
  ])
  assert.equal((await readAiPolicy(pool, owner)).reservedPence, 0)
  assert.equal((await history(first, a)).length, 1)
  for (const patch of [{ items: [a] }, { items: [b, a] }, { mode: "local" }, { locale: "ru" },
    { approval: quote.approval + "." }, { approval: quote.approval.replace(/^\d+/, "1000000000000") }]) {
    assert.equal((await run({ ...ai, approval: quote.approval, ...patch })).status, "blocked")
  }
  assert.equal((await run({ ...ai, approval: quote.approval }, { ...owner, actorId: randomUUID() })).status, "blocked")
  process.env.CROSSCLAUSE_OPENAI_PENCE_PER_USD = "101"
  assert.equal((await confirm(ai, quote)).reason, "expired")
  process.env.CROSSCLAUSE_OPENAI_PENCE_PER_USD = "100"
  const previous = await run(local)
  await revise(schedule, 2)
  assert.equal((await confirm(ai, quote)).status, "blocked")
  assert.equal((await confirm(local, previous)).status, "blocked")
  await allow({ runPence: two.maxPence, monthlyPence: two.maxPence })
  assert.deepEqual(await run(ai), { status: "blocked", reason: "budget", index: 1 })
  await allow()
  const pending = await run(ai)
  await allow()
  assert.equal((await confirm(ai, pending)).reason, "expired")
  assert.equal(calls.length, 0)

  const ready = await run(ai)
  const responses = await Promise.all([confirm(ai, ready), confirm(ai, ready)])
  assert.deepEqual(responses.map(row => row.outcomes.map(entry => entry.status)).sort(),
    [["duplicate", "skipped"], ["reviewed", "reviewed"]])
  assert.equal((await confirm(ai, ready)).outcomes[0].status, "duplicate")
  assert.equal(calls.length, 2)
  assert.deepEqual(calls.map(item => item.input), ready.quotes.map(q => q.details.input))
  assert.deepEqual(calls.map(item => item.instructions), ready.quotes.map(q => q.details.instructions))
  assert.equal((await history(second, b)).length, 2)
  assert.equal((await readAiPolicy(pool, owner)).spentPence, 2)

  const three = { ...ai, items: [a, b, c] }
  malformed = 4
  const partial = await confirm(three, await run(three))
  assert.deepEqual(partial.outcomes.map(row => row.status), ["reviewed", "invalidReview", "skipped"])
  assert.deepEqual(partial.outcomes.map(row => row.pence), [1, 1, undefined])
  assert.equal((await history(first, a)).length, 3)
  assert.equal((await history(second, b)).length, 2)
  assert.deepEqual(await history(first, c), [])
  uncertain = 5
  const failed = await confirm(ai, await run(ai))
  assert.deepEqual(failed.outcomes, [{ status: "uncertain" }, { status: "skipped" }])
  assert.equal((await readAiPolicy(pool, owner)).reservedPence, one.maxPence)

  during = () => revise(schedule, 3)
  const changed = await confirm(ai, await run(ai))
  assert.deepEqual(changed.outcomes.map(row => row.status), ["reviewed", "expired"])
  assert.equal(calls.length, 6)
  during = undefined
  const approved = await run(ai)
  assert.equal(await setProjectArchived(pool, schedule, 1, true), "saved")
  assert.equal((await confirm(ai, approved)).status, "blocked")
  assert.equal(await setProjectArchived(pool, schedule, 2, false), "saved")
  during = async () => {
    if (calls.length === 8) assert.equal(await setProjectArchived(pool, first, 1, true), "saved")
  }
  const withdrawn = await confirm(ai, await run(ai))
  assert.deepEqual(withdrawn.outcomes[0], { status: "withheld", pence: 1 })
  assert.equal(withdrawn.outcomes[1].status, "reviewed")
  assert.equal(await setProjectArchived(pool, first, 2, false), "saved")
  during = undefined
  const prior = await run(local)
  assert.equal((await single(second, { action: "remember", ref: pointer,
    fact: { ...fact, clientId: null, text: "The client pays for delivery." } })).status, "memory")
  assert.equal((await confirm(local, prior)).reason, "memoryChanged")
  assert.equal((await run(ai)).reason, "memoryChanged")
  assert.equal(calls.length, 8)
} finally {
  transport.mock.restore()
  await pool.end()
}
