// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mock } from "node:test"
import { Pool } from "pg"
import { referenceVariable } from "../../../src/lib/contract-references.ts"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { linkContractClause } from "../../../src/server/contract-references.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listOrganisations } from "../../../src/server/organisations.ts"
import { readProjectLinkMap } from "../../../src/server/project-link-map.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"
import { runWordingTrial } from "../../../src/server/wording-trial.ts"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const secret = randomUUID()
const original = "Deliver within 20 days after signature."
const replacement = "Deliver within 10 days after signature."
const artwork = "The customer may supply artwork 15 days after signature."
const text = value => ({ type: "text", text: value })
const clause = (...content) => ({ type: "doc", content: [{ type: "paragraph", content }] })
const calls = []
let duringRequest
let invented = false
const transport = mock.method(globalThis, "fetch", async (_url, options) => {
  const body = JSON.parse(options.body)
  calls.push(body)
  if (duringRequest) await duringRequest()
  const target = JSON.parse(body.input).clauses.find(row => row.text.startsWith(artwork)).key
  const findings = [{ kind: "conflict", target, quote: invented ? "Incorrect quotation." : artwork, alternative: replacement,
    reason: "The supplier could be late before receiving artwork.", suggestion: "Artwork is due on signature." }]
  return Response.json({ status: "completed", model: body.model, usage: { input_tokens: 100, output_tokens: 100 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify({ findings }) }] }] })
})

async function save(scope, clauses, base = 1) {
  const draft = { order: Object.keys(clauses), clauses }
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base, draft })).revision, base + 1)
}

try {
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const owner = { actorId, organisationId }
  const create = async name => {
    const scope = { ...owner, projectId: randomUUID(), contractId: randomUUID() }
    assert(await createProject(pool, scope, scope.projectId, "Private project " + name))
    assert(await createContract(pool, scope, "Private document " + name))
    return scope
  }
  const main = await create("print")
  const schedule = await create("preparation")
  await save(main, { services: clause(text(original)), payment: clause(text("Invoices are due on delivery.")) })
  const ref = randomUUID()
  assert(await linkContractClause(pool, schedule, { id: ref, projectId: main.projectId, contractId: main.contractId,
    clause: "services", revision: 2, relationship: "obligation", wording: "delivery terms" }))
  const related = {
    services: clause(text(artwork + " See "), { type: "textVariable", attrs: referenceVariable(ref, "delivery terms") }),
    payment: clause(text("Unrelated payment details.")),
  }
  await save(schedule, related)
  const map = await readProjectLinkMap(pool, main)
  assert.equal(map.projectId, main.projectId)
  assert.deepEqual(map.editor, owner)
  assert.match(map.trialStamp, /^[0-9a-f]{64}$/)
  assert(map.contracts.every(row => row.canTrial && row.revision === 2))
  const request = { mapProjectId: main.projectId, trialStamp: map.trialStamp, root: main.projectId + "/" + main.contractId + ":services",
    role: "supplier", locale: "en-GB", revision: 2, original, replacement }
  const run = (input = request, token, scope = owner) => runWordingTrial(pool, scope, secret, input, token)
  const preview = async () => {
    const result = await run()
    assert.equal(result.status, "preview")
    return result
  }
  const send = invoice => run(request, invoice.approval)
  const policy = {
    enabled: true, provider: "openai", purposes: ["review"], fields: ["question", "document"],
    projectIds: [main.projectId, schedule.projectId], maxBytes: 16384, retentionDays: 30, monthlyPence: 1000, runPence: 100,
  }
  let version = 0
  const grant = async patch => assert(await saveAiPolicy(pool, owner, version++, { ...policy, ...patch }))
  assert.equal((await run()).status, "denied")
  for (const [patch, status] of [
    [{ projectIds: [main.projectId] }, "denied"], [{ fields: ["question"] }, "denied"],
    [{ maxBytes: 128 }, "size"], [{ runPence: 0 }, "budget"],
  ]) {
    await grant(patch)
    assert.equal((await run()).status, status)
  }
  await grant()
  for (const patch of [{ root: null }, { role: "unknown" }, { replacement: original }, { extra: "ignore" }]) {
    assert.equal((await run({ ...request, ...patch })).status, "invalid")
  }
  assert.equal((await run({ ...request, original: "Forged wording" })).status, "stale")
  const initial = await preview()
  assert.equal(initial.documents, 2)
  assert.equal(initial.clauses, 3)
  assert(initial.maxPence > 0 && initial.input.includes(artwork))
  for (const hidden of ["Private", "Unrelated", actorId, organisationId, ref, map.trialStamp, main.projectId, schedule.contractId]) {
    assert(!initial.input.includes(hidden))
  }
  assert.equal((await run({ ...request, role: "customer" }, initial.approval)).status, "expired")
  assert.equal((await run({ ...request, replacement: "Deliver on signature." }, initial.approval)).status, "expired")
  assert.equal((await run(request, initial.approval, { ...owner, actorId: randomUUID() })).status, "denied")
  assert.equal(await setProjectArchived(pool, schedule, 1, true), "saved")
  assert.equal((await send(initial)).status, "denied")
  assert.equal(await setProjectArchived(pool, schedule, 2, false), "saved")
  await save(schedule, related, 2)
  assert.equal((await run()).status, "stale")
  assert.equal((await send(initial)).status, "stale")
  request.trialStamp = (await readProjectLinkMap(pool, main)).trialStamp
  assert.notEqual(request.trialStamp, map.trialStamp)
  assert.equal((await send(initial)).status, "expired")
  assert.equal(calls.length, 0)
  const priced = await preview()
  const replies = await Promise.all([send(priced), send(priced)])
  assert.deepEqual(replies.map(row => row.status).sort(), ["analysed", "duplicate"])
  const report = replies.find(row => row.status === "analysed")
  assert.equal(report.findings[0].key, schedule.projectId + "/" + schedule.contractId + ":services")
  assert.equal(calls.length, 1)
  assert.equal(calls[0].input, priced.input)
  assert.equal(calls[0].instructions, priced.instructions)
  invented = true
  assert.deepEqual(await send(await preview()), { status: "invalidReview", pence: 1 })
  invented = false
  duringRequest = () => save(schedule, related, 3)
  assert.deepEqual(await send(await preview()), { status: "withheld", pence: 1 })
  request.trialStamp = (await readProjectLinkMap(pool, main)).trialStamp
  duringRequest = () => grant({ projectIds: [main.projectId] })
  assert.deepEqual(await send(await preview()), { status: "withheld", pence: 1 })
  duringRequest = undefined
  await grant()
  assert.equal((await send(await preview())).status, "analysed")
  assert.equal((await readAiPolicy(pool, owner)).spentPence, 5)
  assert.equal((await readContract(pool, main)).revision, 2)
  assert.equal((await readContract(pool, schedule)).revision, 4)
  assert.deepEqual((await readProjectLinkMap(pool, main)).links, map.links)
} finally {
  transport.mock.restore()
  await pool.end()
}
