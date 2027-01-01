// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mock } from "node:test"
import { Pool } from "pg"
import { modelFor } from "../../../src/lib/model-chat.ts"
import { managePlaybooks } from "../../../src/server/agent-playbooks.ts"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { readClauseProposals } from "../../../src/server/clause-proposals.ts"
import { reviewWording } from "../../../src/server/contract-review.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listOrganisations, withOrganisationRead } from "../../../src/server/organisations.ts"
import { decidePlaybookRepair, runPlaybookRepair } from "../../../src/server/playbook-repair.ts"
import { createProject } from "../../../src/server/projects.ts"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const secret = randomUUID()
const calls = []
let answer, onDispatch
const transport = mock.method(globalThis, "fetch", async (url, options) => {
  assert.equal(url, "https://api.openai.com/v1/responses")
  const body = JSON.parse(options.body)
  calls.push(body)
  if (onDispatch) await onDispatch()
  return Response.json({ model: body.model, status: "completed", usage: { input_tokens: 85, output_tokens: 30 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify(answer) }] }] })
})
const playbook = { id: randomUUID(), version: 1 }
const criteria = ["Deposits must be refundable.", "The client must pay invoices within 14 days of receipt."]
const terms = ["Invoices must be paid within 30 days of receipt.", "The client has 21 days from receipt to pay invoices.",
  "A deposit is due at signing."]
const revised = [terms[0].replace("30", "14"), terms[1].replace("21", "14"), terms[2]]
const edits = ["30", "21"].map((original, i) => ({
  clause: String(i + 1), original, replacement: "14", criteria: [2],
  reason: "Align the invoice periods.", expectedEffect: "The client has less time to settle invoices.",
}))
const repair = { summary: "Both invoice deadlines would become consistent.", edits }
const assessment = { findings: [
  { criterion: 1, verdict: "missing", severity: "medium", evidence: [],
    reason: "No refund right is stated.", next: "Confirm whether a deposit is refundable." },
  { criterion: 2, verdict: "supported", severity: "none", evidence: revised.slice(0, 2).map((quote, i) => ({
    clause: String(i + 1), quote,
  })), reason: "Both terms require payment in 14 days.", next: "Confirm the receipt date." },
] }
const accept = offer => ({ action: "accept", ticket: offer.ticket, replayApproval: offer.replay.approval })
try {
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const project = { actorId, organisationId, projectId: randomUUID() }
  assert(await createProject(pool, project, project.projectId, "Invoice terms"))
  const policy = { enabled: true, provider: "openai", purposes: ["review", "drafting"], projectIds: [project.projectId],
    fields: ["question", "document"], maxBytes: 16_384, retentionDays: 30, monthlyPence: 1000, runPence: 500 }
  const savePlan = async (scope, version) => assert.equal((await managePlaybooks(pool, scope, secret, {
    action: "save", id: playbook.id, version, input: { name: "Private checklist", contractType: "Supply", clientId: null,
      goal: "Private goal", role: "supplier", profile: "nonPayment", steps: ["review"], pause: "each", rules: [], criteria },
  })).status, "ok")

  async function fixture() {
    const scope = { ...project, contractId: randomUUID() }
    assert(await createContract(pool, scope, "Supplier terms"))
    const order = terms.map(() => "clause-" + randomUUID())
    const clauses = Object.fromEntries(terms.map((text, i) => [order[i], {
      type: "doc", attrs: { title: "Term " + (i + 1) }, content: [{ type: "paragraph", content: [{ type: "text", text }] }],
    }]))
    const save = async (base, draft) => assert.equal(
      (await saveContract(pool, scope, { requestId: randomUUID(), base, draft })).status, "saved")
    await save(1, { order, clauses })
    const request = { revision: 2, depth: "auto", locale: "en-GB", route: modelFor("review"), playbook, criteria: [2] }
    const run = (approval, changes = {}) => runPlaybookRepair(pool, scope, secret, { ...request, ...changes }, approval)
    const offer = async () => {
      answer = repair
      const quote = await run()
      assert.equal(quote.status, "preview")
      const result = await run(quote.approval)
      assert.equal(result.status, "proposed")
      assert.equal(result.edits.length, 2)
      assert.equal(result.replay.status, "preview")
      assert(result.replay.maxPence > 0)
      assert.equal(calls.at(-1).input, quote.input)
      return result
    }
    const current = () => readContract(pool, scope)
    const entries = async index => (await readClauseProposals(pool, scope, { clause: order[index] })).entries
    const decide = input => decidePlaybookRepair(pool, scope, secret, input)
    return { scope, run, offer, current, entries, decide, save, draft: { order, clauses } }
  }

  const main = await fixture()
  await savePlan(main.scope, 0)
  assert(await saveAiPolicy(pool, project, 0, { ...policy, purposes: ["review"] }))
  assert.equal((await main.run()).status, "denied")
  assert(await saveAiPolicy(pool, project, 1, { ...policy, runPence: 0 }))
  assert.equal((await main.run()).status, "budget")
  assert(await saveAiPolicy(pool, project, 2, policy))
  for (const choice of [[], [0], ["2"], [2, 2], [3], [null], criteria]) {
    assert.equal((await main.run(undefined, { criteria: choice })).status, "invalid")
  }
  assert.equal((await main.run(undefined, { clauses: terms })).status, "invalid")
  const quote = await main.run()
  assert.equal(quote.status, "preview")
  assert(!("data" in quote))
  assert.deepEqual(JSON.parse(quote.input), {
    criteria: [{ criterion: 2, text: criteria[1] }], role: "supplier", clauses: reviewWording(main.draft),
  })
  assert.equal((await main.run(quote.approval, { criteria: [1] })).status, "expired")
  assert.equal(calls.length, 0)
  answer = { ...repair, edits: [edits[0], { ...edits[1], original: "70" }] }
  assert.deepEqual(await main.run(quote.approval), { status: "invalidAnswer", pence: 1 })
  assert.equal((await main.run(quote.approval)).status, "duplicate")
  answer = { summary: "Which invoice terms take precedence?", edits: [] }
  const question = await main.run((await main.run()).approval)
  assert.equal(question.summary, answer.summary)
  assert.equal(question.ticket, undefined)
  assert.equal(question.replay, undefined)

  const group = await main.offer()
  const choice = accept(group)
  const before = calls.length
  const projection = JSON.parse(group.replay.input)
  assert.deepEqual(projection.criteria, criteria)
  assert.deepEqual(projection.clauses.map(item => item.text), revised)
  assert.deepEqual(await main.entries(0), [])
  for (const invalid of [{ ...choice, edits: [group.edits[0]] }, { ...choice, ticket: choice.ticket + "x" },
    { ...choice, replayApproval: quote.approval }, { action: "reject", ticket: group.ticket, reason: " " }]) {
    assert.notEqual((await main.decide(invalid)).status, "saved")
  }
  assert.equal((await decidePlaybookRepair(pool, { ...main.scope, actorId: randomUUID() }, secret, choice)).status, "invalid")
  const quoteClock = mock.method(Date, "now", () => group.replay.expires + 1)
  try { assert.equal((await main.decide(choice)).status, "expired") } finally { quoteClock.mock.restore() }
  assert.equal((await main.current()).revision, 2)
  assert.equal(calls.length, before)
  const future = Date.now() + 31 * 60_000
  const clock = mock.method(Date, "now", () => future)
  try { assert.equal((await main.decide(choice)).status, "expired") } finally { clock.mock.restore() }
  assert.equal((await main.current()).revision, 2)
  answer = assessment
  onDispatch = async () => assert.equal((await main.current()).revision, 3)
  const responses = await Promise.all([main.decide(choice), main.decide(choice)])
  onDispatch = undefined
  assert(responses.every(value => value.status === "saved" && value.revision === 3))
  assert.deepEqual(responses.map(value => value.replay.status).sort(), ["assessed", "duplicate"])
  assert.deepEqual(responses.find(value => value.replay.status === "assessed").replay.findings, assessment.findings)
  assert.equal(calls.at(-1).input, group.replay.input)
  assert.equal(calls.at(-1).instructions, group.replay.instructions)
  assert.deepEqual(reviewWording(responses[0].update.draft), projection.clauses)
  assert.equal((await main.decide(choice)).replay.status, "duplicate")
  assert.equal(calls.length, before + 1)
  const audit = await withOrganisationRead(pool, main.scope, async client => (await client.query(
    "SELECT created_by, proposal_batch FROM crossclause.contract_revision " +
    "WHERE (organisation_id, project_id, contract_id, revision) = ($1, $2, $3, 3)",
    [organisationId, project.projectId, main.scope.contractId])).rows)
  assert.deepEqual(audit, [{ created_by: actorId, proposal_batch: true }])
  for (const index of [0, 1]) {
    const history = await main.entries(index)
    assert.equal(history.length, 1)
    assert.equal(history[0].status, "accepted")
    for (const privateField of [repair.summary, ...criteria, group.ticket]) assert(!JSON.stringify(history).includes(privateField))
  }
  assert.deepEqual(await main.entries(2), [])

  const other = await fixture()
  const rejection = await other.offer()
  const reject = { ticket: rejection.ticket, action: "reject", reason: "Discuss the finance team's request." }
  const count = calls.length
  assert.deepEqual(await other.decide(reject), { status: "saved", revision: null })
  assert.deepEqual(await other.decide(reject), { status: "saved", revision: null })
  assert.notEqual((await other.decide(accept(rejection))).status, "saved")
  assert.equal((await other.entries(0))[0].status, "rejected")
  assert.equal((await other.current()).revision, 2)
  assert.equal(calls.length, count)
  const free = await other.offer()
  assert.equal((await other.decide({ ticket: free.ticket, action: "accept" })).revision, 3)
  assert.equal((await other.decide(accept(free))).replay.status, "duplicate")
  assert.equal(calls.length, count + 1)

  const failed = await fixture()
  const replay = accept(await failed.offer())
  answer = { findings: [assessment.findings[0]] }
  const saved = await failed.decide(replay)
  assert.equal(saved.revision, 3)
  assert.deepEqual(saved.replay, { status: "invalidAnswer", pence: 1 })
  assert.equal((await failed.decide(replay)).replay.status, "duplicate")

  const stale = await fixture()
  const outdated = accept(await stale.offer())
  const draft = structuredClone(stale.draft)
  draft.clauses[draft.order[1]].content[0].content[0].text = "New payment terms."
  await stale.save(2, draft)
  assert.equal((await stale.decide(outdated)).status, "stale")
  assert.deepEqual(await stale.entries(0), [])

  const changed = await fixture()
  const pending = accept(await changed.offer())
  const fresh = await changed.run()
  answer = repair
  onDispatch = () => savePlan(changed.scope, 1)
  assert.deepEqual(await changed.run(fresh.approval), { status: "withheld", pence: 1 })
  onDispatch = undefined
  assert.equal((await changed.decide(pending)).status, "stale")
  assert.equal((await changed.run()).status, "changed")
  assert.equal((await changed.current()).revision, 2)
  assert.deepEqual(await changed.entries(0), [])
  const ledger = await readAiPolicy(pool, project)
  assert.equal(ledger.spentPence, calls.length)
  assert.equal(ledger.reservedPence, 0)
} finally {
  transport.mock.restore()
  await pool.end()
}
