// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mock } from "node:test"
import { Pool } from "pg"
import { referenceVariable } from "../../../src/lib/contract-references.ts"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { readClauseProposals, recordClauseProposal } from "../../../src/server/clause-proposals.ts"
import { linkContractClause } from "../../../src/server/contract-references.ts"
import { runContractTest } from "../../../src/server/contract-tests.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { runMemoryImpact } from "../../../src/server/memory-impact.ts"
import { listOrganisations } from "../../../src/server/organisations.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const secret = randomUUID()
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const statements = ["The Supplier maintains insurance.", "The Client receives evidence of cover."]
const replacements = ["Work starts only after the Supplier obtains insurance.", "The Client receives evidence before work starts."]
const calls = []
let malformed = false
let duringRequest
const transport = mock.method(globalThis, "fetch", async (_url, options) => {
  const body = JSON.parse(options.body)
  calls.push(body)
  if (duringRequest) await duringRequest()
  const { clauses } = JSON.parse(body.input)
  const evidence = statements.map(quote => ({ key: clauses.find(row => row.text.includes(quote)).key, quote }))
  const result = {
    summary: "Review cover and the related certificate before starting work.",
    risks: [{ level: "high", reason: "The duty assumes continuous cover.", company: "Work could breach the undertaking.",
      counterparty: "The Client could lack evidence.", evidence }],
    edits: evidence.map(({ key, quote }, i) => ({ key, original: quote, replacement: replacements[i],
      reason: "Coordinate commencement and evidence.", expectedEffect: "Both duties depend on cover." })),
  }
  if (malformed) result.edits[1].original = "Words absent from the agreement."
  return Response.json({ status: "completed", model: body.model, usage: { input_tokens: 100, output_tokens: 100 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify(result) }] }] })
})

const ref = ({ id, version }) => ({ id, version })
const address = ({ projectId, contractId }) => ({ projectId, contractId })
const clause = "services"
const entries = async scope => (await readClauseProposals(pool, scope, { clause })).entries
async function revise(scope, base, text, link) {
  const content = [{ type: "text", text }]
  if (link) content.push({ type: "textVariable", attrs: referenceVariable(link, "the schedule") })
  const draft = { order: [clause, "payment"], clauses: {
    [clause]: { type: "doc", content: [{ type: "paragraph", content }] },
    payment: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Unrelated payment terms." }] }] },
  } }
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base, draft })).revision, base + 1)
}

try {
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const owner = { actorId, organisationId }
  const documents = [randomUUID(), randomUUID()].sort().map(projectId => ({ ...owner, projectId, contractId: randomUUID() }))
  const [agreement, schedule] = documents
  for (const [index, scope] of documents.entries()) {
    assert(await createProject(pool, scope, scope.projectId, "Internal project " + index))
    assert(await createContract(pool, scope, "Internal agreement " + index))
  }
  const link = randomUUID()
  await revise(schedule, 1, statements[1])
  assert(await linkContractClause(pool, agreement, { ...schedule, id: link, clause, revision: 2,
    relationship: "obligation", wording: "the schedule" }))
  await revise(agreement, 1, statements[0], link)
  const single = request => runContractTest(pool, agreement, secret, request)
  const prior = { kind: "confirmed", text: "Our insurance is active.", source: "Private broker email" }
  const current = { kind: "confirmed", text: "Our insurance has lapsed.", source: "Private finance note" }
  const remember = async (fact, previous) => {
    const result = await single({ action: "remember", fact: { ...fact, clientId: null }, ...(previous && { ref: previous }) })
    assert.equal(result.status, "memory")
    return ref(result.facts.find(entry => entry.text === fact.text))
  }
  const old = await remember(prior)
  const saved = await single({ action: "save", revision: 2, definition: {
    title: "Private review label", role: "supplier", clause, expectation: "Private test objective",
    baseline: 2, facts: [{ party: "company", ...prior, memory: old }],
  } })
  assert.equal(saved.status, "saved")
  const target = { ...address(agreement), fact: await remember(current, old) }
  const root = { ...address(agreement), revision: 2, clause }
  const request = { ...target, roots: [root], locale: "en-GB" }
  const run = (operation, scope = owner) => runMemoryImpact(pool, scope, secret, operation)
  const analyse = { action: "analyse", request }
  const preview = async () => {
    const receipt = await run(analyse)
    assert.equal(receipt.status, "preview")
    return receipt
  }
  const dispatch = ({ approval }) => run({ ...analyse, approval })
  const accept = ({ ticket }) => run({ action: "accept", target, ticket })
  const offer = async () => {
    const report = await dispatch(await preview())
    assert.equal(report.status, "analysed")
    assert(report.ticket)
    assert.equal(report.edits.length, 2)
    return report
  }
  const heads = () => Promise.all(documents.map(async scope => (await readContract(pool, scope)).revision))
  const policy = {
    enabled: true, provider: "openai", purposes: ["review", "drafting"], fields: ["question", "document", "deal"],
    projectIds: documents.map(item => item.projectId), maxBytes: 16384, retentionDays: 30, monthlyPence: 1000, runPence: 100,
    routes: { defaultModel: "gpt-6.3-astra", overrides: { review: "gpt-6.2-sol" }, defaultDepth: "low", depths: { review: "medium" } },
  }
  let version = 0
  const grant = async patch => assert(await saveAiPolicy(pool, owner, version++, { ...policy, ...patch }))
  assert.equal((await run(analyse)).status, "denied")
  for (const restriction of [{ purposes: ["review"] }, { fields: ["question", "document"] },
    { projectIds: [agreement.projectId] }]) {
    await grant(restriction)
    assert.notEqual((await run(analyse)).status, "preview")
  }
  await grant({ runPence: 0 })
  assert.equal((await run(analyse)).status, "budget")
  await grant()
  for (const roots of [[], [root, root], Array(9).fill(root), [{ ...root, revision: 0 }], [null]]) {
    assert.equal((await run({ action: "analyse", request: { ...request, roots } })).status, "invalid")
  }
  const quoted = await preview()
  assert.deepEqual([quoted.provider, quoted.model, quoted.depth, quoted.retentionDays, quoted.origin],
    ["OpenAI", "gpt-6.2-sol", "medium", 30, "https://api.openai.com"])
  assert(quoted.maxPence > 0 && quoted.bytes > 0)
  assert.equal((await readAiPolicy(pool, owner)).reservedPence, 0)
  assert.equal(quoted.passages.length, 2)
  const payload = JSON.parse(quoted.input)
  assert.equal(payload.previous.text, prior.text)
  assert.equal(payload.current.text, current.text)
  assert.equal(payload.clauses.length, 2)
  for (const hidden of [prior.source, current.source, saved.test.definition.title, saved.test.definition.expectation,
    "Internal project", "Internal agreement", "Unrelated payment terms", old.id, actorId, organisationId, link,
    ...documents.flatMap(doc => [doc.projectId, doc.contractId])]) assert(!quoted.input.includes(hidden))

  const { approval } = quoted
  for (const patch of [{ approval: approval + "!" }, { request: { ...request, locale: "ru" } },
    { request: { ...request, roots: [{ ...root, clause: "payment" }] } }]) {
    assert.notEqual((await run({ ...analyse, approval, ...patch })).status, "analysed")
  }
  assert.notEqual((await run({ ...analyse, approval }, { ...owner, actorId: randomUUID() })).status, "analysed")
  const later = Date.now() + 301000
  const clock = mock.method(Date, "now", () => later)
  try {
    assert.equal((await dispatch(quoted)).status, "expired")
  } finally { clock.mock.restore() }
  await grant()
  assert.notEqual((await dispatch(quoted)).status, "analysed")
  const stale = await preview()
  await revise(schedule, 2, statements[1])
  assert.notEqual((await dispatch(stale)).status, "analysed")
  const withdrawn = await preview()
  assert.equal(await setProjectArchived(pool, schedule, 1, true), "saved")
  assert.notEqual((await dispatch(withdrawn)).status, "analysed")
  assert.equal(await setProjectArchived(pool, schedule, 2, false), "saved")
  assert.equal(calls.length, 0)

  const fresh = await preview()
  const results = await Promise.all([dispatch(fresh), dispatch(fresh)])
  assert.deepEqual(results.map(row => row.status).sort(), ["analysed", "duplicate"])
  assert.equal(calls.length, 1)
  assert.equal(calls[0].input, fresh.input)
  assert.equal(calls[0].instructions, fresh.instructions)
  assert.equal((await readAiPolicy(pool, owner)).spentPence, 1)
  const pending = results.find(row => row.status === "analysed")
  assert.equal(pending.pence, 1)
  assert.equal(pending.conditional, false)
  assert.equal(pending.risks[0].evidence.length, 2)
  assert(pending.ticket)
  assert.notEqual((await accept({ ticket: pending.ticket + "!" })).status, "saved")
  await revise(schedule, 3, statements[1])
  assert.notEqual((await accept(pending)).status, "saved")
  assert.deepEqual(await heads(), [2, 4])

  malformed = true
  const invalid = await dispatch(await preview())
  assert.equal(invalid.status, "invalidReview")
  assert.equal(invalid.pence, 1)
  assert.equal(invalid.ticket, undefined)
  malformed = false
  duringRequest = () => revise(schedule, 4, statements[1])
  const withheld = await dispatch(await preview())
  assert.equal(withheld.status, "withheld")
  assert.equal(withheld.pence, 1)
  assert.equal(withheld.edits, undefined)
  duringRequest = undefined

  const oldOffer = await offer()
  const previousQuote = await preview()
  const changes = await remember({ ...current, text: "Cover is suspended pending renewal." }, target.fact)
  assert.notEqual((await dispatch(previousQuote)).status, "analysed")
  assert.notEqual((await accept(oldOffer)).status, "saved")
  assert.equal(calls.length, 4)
  target.fact = request.fact = changes
  assert.deepEqual(await entries(agreement), [])
  assert.deepEqual(await entries(schedule), [])

  const revoked = await offer()
  await grant({ projectIds: [agreement.projectId] })
  assert.notEqual((await accept(revoked)).status, "saved")
  assert.deepEqual(await heads(), [2, 5])
  await grant()

  // Force a logical conflict in the second proposal after the first agreement could have been revised.
  const collision = await offer()
  const other = collision.edits.find(edit => edit.original === statements[1])
  const insert = await recordClauseProposal(pool, schedule, { ...other, revision: 5, range: other,
    replacement: "Another proposal.", scenario: "", sources: [] })
  assert.equal(insert.status, "saved")
  assert.notEqual((await accept(collision)).status, "saved")
  assert.deepEqual(await heads(), [2, 5])
  assert.deepEqual(await entries(agreement), [])
  assert.deepEqual((await entries(schedule)).map(row => row.id), [other.id])

  const decision = await offer()
  const accepted = await accept(decision)
  assert.equal(accepted.status, "saved")
  assert.equal(accepted.revisions.length, 2)
  await accept(decision)
  assert.deepEqual(await heads(), [3, 6])
  for (const [i, scope] of documents.entries()) {
    const revised = await readContract(pool, scope)
    assert(JSON.stringify(revised.draft).includes(replacements[i]))
    const shared = (await entries(scope)).filter(row => row.status === "accepted")
    assert.equal(shared.length, 1)
    assert.equal(shared[0].replacement, replacements[i])
    for (const hidden of [current.source, prior.source, old.id, saved.test.definition.title, decision.summary]) {
      assert(!JSON.stringify(shared).includes(hidden))
    }
  }
  assert.deepEqual((await single({ action: "list" })).tests[0].definition, saved.test.definition)
  assert.deepEqual((await single({ action: "history", test: ref(saved.test) })).runs, [])
  assert.equal(calls.length, 7)
  assert.equal((await readAiPolicy(pool, owner)).spentPence, 7)

  // An interrupted request can still be billable and cannot be retried on the old approval.
  request.roots = [{ ...root, revision: 3 }]
  const interrupted = await preview()
  duringRequest = async () => { throw new Error("No provider receipt") }
  const unknown = await dispatch(interrupted)
  assert.equal(unknown.status, "uncertain")
  assert.equal(unknown.pence, undefined)
  assert.equal((await readAiPolicy(pool, owner)).reservedPence, interrupted.maxPence)
  assert.equal((await dispatch(interrupted)).status, "duplicate")
  assert.equal(calls.length, 8)
} finally {
  transport.mock.restore()
  await pool.end()
}
