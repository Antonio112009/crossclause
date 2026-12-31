// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mock } from "node:test"
import { Pool } from "pg"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listOrganisations } from "../../../src/server/organisations.ts"
import { readProjectLinkMap } from "../../../src/server/project-link-map.ts"
import { createProject } from "../../../src/server/projects.ts"
import { runWordingOptions, runWordingTrial } from "../../../src/server/wording-trial.ts"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const secret = randomUUID()
const original = "Deliver within 20 days after signature."
const alternatives = [10, 18].map(days => original.replace("20", String(days)))
const calls = []
let duringRequest
let incomplete = false
const transport = mock.method(globalThis, "fetch", async (_url, init) => {
  const body = JSON.parse(init.body)
  calls.push(body)
  if (duringRequest) await duringRequest()
  const options = JSON.parse(body.input).change.alternatives.map(({ id, text }) => ({
    id, original, alternative: text, findings: [],
    supplier: { level: "weaker", reason: "The supplier has less time to deliver." },
    customer: { level: "stronger", reason: "The customer may seek earlier delivery." },
  }))
  if (incomplete) options.pop()
  return Response.json({ status: "completed", model: body.model, usage: { input_tokens: 100, output_tokens: 100 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify({ options }) }] }] })
})

try {
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const owner = { actorId, organisationId }
  const scope = { ...owner, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, owner, scope.projectId, "Private comparison"))
  assert(await createContract(pool, scope, "Private contract"))
  const services = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: original }] }] }
  const draft = { order: ["services"], clauses: { services } }
  assert.equal((await saveContract(pool, scope, { base: 1, requestId: randomUUID(), draft })).revision, 2)
  const map = await readProjectLinkMap(pool, scope)
  const basis = { mapProjectId: scope.projectId, trialStamp: map.trialStamp, root: map.contracts[0].nodes[0].key,
    role: "supplier", locale: "en-GB", revision: 2, original }
  const input = { ...basis, alternatives }
  const single = { ...basis, replacement: alternatives[0] }
  const run = (request = input, token) => runWordingOptions(pool, owner, secret, request, token)
  const preview = async () => {
    const result = await run()
    assert.equal(result.status, "preview")
    return result
  }
  const send = quote => run(input, quote.approval)
  const policy = {
    enabled: true, provider: "openai", purposes: ["review"], fields: ["question", "document"],
    projectIds: [scope.projectId], maxBytes: 16384, retentionDays: 30, monthlyPence: 1000, runPence: 100,
  }
  let version = 0
  const grant = async patch => assert(await saveAiPolicy(pool, owner, version++, { ...policy, ...patch }))
  assert.equal((await run()).status, "denied")
  await grant({ fields: ["question"] })
  assert.equal((await run()).status, "denied")
  await grant({ runPence: 0 })
  assert.equal((await run()).status, "budget")
  await grant()
  for (const invalid of [single, null, { ...input, extra: "ignored" }, { ...input, alternatives: [original, ...alternatives] }]) {
    assert.equal((await run(invalid)).status, "invalid")
  }
  assert.equal((await run({ ...input, original: "Forged" })).status, "stale")
  assert.equal((await run({ ...input, alternatives: ["z".repeat(16_000), ...alternatives] })).status, "size")
  const quote = await preview()
  assert.equal(quote.clauses, 1)
  assert(quote.maxPence > 0)
  for (const patch of [
    { role: "customer" }, { alternatives: alternatives.toReversed() },
    { alternatives: [alternatives[0], "Deliver immediately."] },
    { alternatives: [...alternatives, "Deliver immediately."] },
  ]) assert.equal((await run({ ...input, ...patch }, quote.approval)).status, "expired")
  assert.equal((await runWordingTrial(pool, owner, secret, input)).status, "invalid")
  assert.equal((await runWordingTrial(pool, owner, secret, single, quote.approval)).status, "expired")
  assert.equal((await send(await runWordingTrial(pool, owner, secret, single))).status, "expired")
  assert.equal(calls.length, 0)
  const replies = await Promise.all([send(quote), send(quote)])
  assert.deepEqual(replies.map(row => row.status).sort(), ["analysed", "duplicate"])
  assert.deepEqual(replies.find(row => row.status === "analysed").options.map(o => o.alternative), alternatives)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].input, quote.input)
  assert.equal(calls[0].instructions, quote.instructions)
  incomplete = true
  assert.deepEqual(await send(await preview()), { status: "invalidReview", pence: 1 })
  incomplete = false
  duringRequest = () => grant({ fields: ["question"] })
  assert.deepEqual(await send(await preview()), { status: "withheld", pence: 1 })
  duringRequest = undefined
  await grant()
  assert.equal((await send(await preview())).status, "analysed")
  assert.equal((await readAiPolicy(pool, owner)).spentPence, 4)
  const saved = await readContract(pool, scope)
  assert.equal(saved.revision, 2)
  assert.deepEqual(saved.draft, draft)
} finally {
  transport.mock.restore()
  await pool.end()
}
