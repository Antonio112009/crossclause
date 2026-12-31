// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mock } from "node:test"
import { Pool } from "pg"
import { runAgentTask } from "../../../src/server/agent-task.ts"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { readClauseProposals, recordClauseProposal } from "../../../src/server/clause-proposals.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { openDocumentConversations, startDocumentConversation } from "../../../src/server/document-conversations.ts"
import { runModelQuestion } from "../../../src/server/model-chat.ts"
import { listOrganisations } from "../../../src/server/organisations.ts"
import { createProject } from "../../../src/server/projects.ts"
import { decideReviewFinding } from "../../../src/server/review-decisions.ts"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const secret = randomUUID()
const order = ["services", "payment", "acceptance"]
const original = ["Final invoices fall due in 20 days.", "Pay the final invoice within 30 days.", "Pay the deposit within 3 days."]
const agreed = [original[0].replace("20", "14"), original[1].replace("30", "14"), original[2]]
const paragraph = text => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] })
const draft = texts => ({ order, clauses: Object.fromEntries(order.map((id, i) => [id, paragraph(texts[i])])) })
const evidence = texts => texts.slice(0, 2).map((quote, i) => ({ clause: String(i + 1), quote }))
const conflict = { kind: "contradiction", severity: "high", title: "Two deadlines for one invoice", party: "Supplier",
  risk: "The client could dispute a demand for payment.", question: "", evidence: evidence(original),
  edits: evidence(original).map(({ clause, quote }, index) => ({
    clause, original: quote, replacement: agreed[index], reason: "Align the final payment deadline.",
    expectedEffect: "Only one deadline applies to final invoices.",
  })) }
const discovery = { summary: "Private assessment of the discrepancy.", findings: [conflict] }
const clean = { summary: "No further discrepancy found.", findings: [] }
const calls = []
let output, inspect
const transport = mock.method(globalThis, "fetch", async (url, options) => {
  assert.equal(url, "https://api.openai.com/v1/responses")
  const body = JSON.parse(options.body)
  calls.push({ body, atDispatch: await inspect?.() })
  return Response.json({ model: body.model, status: "completed", usage: { input_tokens: 100, output_tokens: 100 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify(output) }] }] })
})

try {
  const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const project = { actorId, organisationId, projectId: randomUUID() }
  assert(await createProject(pool, project, project.projectId, "Invoice corrections"))
  let version = 0
  const grant = async changes => assert(await saveAiPolicy(pool, project, version++, {
    enabled: true, provider: "openai", purposes: ["review", "drafting"], fields: ["question", "document"],
    projectIds: [project.projectId], maxBytes: 16_384, retentionDays: 30, monthlyPence: 5000, runPence: 500, ...changes,
  }))
  async function fixture() {
    const scope = { ...project, contractId: randomUUID() }
    assert(await createContract(pool, scope, "Payment terms"))
    const save = texts => saveContract(pool, scope, { requestId: randomUUID(), base: 2, draft: draft(texts) })
    assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft: draft(original) })).status, "saved")
    const conversation = randomUUID()
    assert(await startDocumentConversation(pool, scope, conversation, "Private correction"))
    const base = { conversation, revision: 2, locale: "en-GB" }
    const repair = { ...base, action: "repair", goal: "Use our agreed 14 days for final invoices only.",
      route: "gpt-6.3-astra", depth: "low" }
    const ordinary = { conversation, revision: 2, consistency: true, field: "document", purpose: "review",
      question: repair.goal, route: repair.route, depth: repair.depth }
    const run = (input, approval) => runAgentTask(pool, scope, secret, input, approval)
    const review = approval => runModelQuestion(pool, scope, secret, ordinary, approval)
    const apply = turn => ({ ...base, action: "apply", turn: turn.turnId, finding: turn.review.findings[0].id })
    const discover = async () => {
      output = discovery
      const result = await run(repair, (await run(repair)).approval)
      assert.equal(result.status, "answered")
      return result.conversation.messages.at(-1)
    }
    const current = () => readContract(pool, scope)
    const history = async () => (await openDocumentConversations(pool, scope)).find(c => c.id === conversation).messages
    const proposals = async clause => (await readClauseProposals(pool, scope, { clause })).entries
    return { scope, save, repair, run, review, apply, discover, current, history, proposals }
  }
  const main = await fixture()
  const { run, repair } = main
  await grant({ purposes: ["review"] })
  assert.equal((await run(repair)).status, "denied")
  await grant({ fields: ["question"] })
  assert.equal((await run(repair)).status, "denied")
  await grant()
  for (const goal of ["21 days", "21 день", "10 рабочих дней", "30"]) {
    assert.equal((await run({ ...repair, goal })).status, "invalid")
  }
  const request = await run(repair)
  assert.equal(request.status, "preview")
  assert.equal(request.priorPence, 0)
  assert(request.maxPence > 0)
  assert.equal((await run({ ...repair, goal: "Use 7 days." }, request.approval)).status, "expired")
  assert.equal((await main.review(request.approval)).status, "expired")
  assert.equal(calls.length, 0)
  output = discovery
  const discovered = await run(repair, request.approval)
  assert.equal(discovered.status, "answered")
  assert.equal(calls[0].body.input, request.input)
  assert.equal((await run(repair, request.approval)).status, "duplicate")
  const turn = discovered.conversation.messages.at(-1)
  assert.deepEqual(turn.review.task, { kind: "repair" })
  const edits = turn.review.findings[0].edits
  assert.deepEqual(edits.map(edit => [edit.clause, edit.status]), [["services", "pending"], ["payment", "pending"]])
  const apply = main.apply(turn)
  const quote = await run(apply)
  assert.equal(quote.status, "preview")
  assert.equal(quote.priorPence, discovered.pence)
  assert.equal(quote.revision, 3)
  assert.equal(quote.depth, repair.depth)
  assert.equal(quote.model, request.model)
  const projected = JSON.parse(quote.input)
  assert.deepEqual(projected.agreement.map(row => row.text), agreed)
  assert.equal(quote.historyCount, 0)
  for (const hidden of [turn.turnId, apply.finding, actorId, apply.conversation, discovery.summary, conflict.risk, edits[0].reason]) {
    assert(!quote.input.includes(hidden))
  }
  assert.equal((await run({ ...apply, edits: [edits[0]] }, quote.approval)).status, "invalid")
  assert.equal((await run({ ...apply, action: "recheck" })).status, "stale")
  assert.equal((await run(apply, request.approval)).status, "expired")
  assert.equal((await run({ ...apply, locale: "ru" }, quote.approval)).status, "expired")
  const separate = randomUUID()
  assert(await startDocumentConversation(pool, main.scope, separate, "Different thread"))
  assert.equal((await run({ ...apply, finding: randomUUID() }, quote.approval)).status, "expired")
  for (const change of [{ conversation: separate }, { turn: randomUUID() }]) {
    assert.equal((await run({ ...apply, ...change }, quote.approval)).status, "denied")
  }
  process.env.CROSSCLAUSE_OPENAI_PENCE_PER_USD = "110"
  assert.equal((await run(apply, quote.approval)).status, "expired")
  process.env.CROSSCLAUSE_OPENAI_PENCE_PER_USD = "100"
  await grant({ purposes: ["review"] })
  assert.equal((await run(apply, quote.approval)).status, "denied")
  await grant({ runPence: quote.maxPence })
  assert.equal((await run(apply)).status, "budget")
  await grant()
  assert.equal((await run(apply, quote.approval)).status, "expired")
  assert.equal(calls.length, 1)
  assert.equal((await main.current()).revision, 2)
  assert.deepEqual(await main.proposals("services"), [])

  // Racing identical approvals may compete for a single recheck, never a second save or charge.
  const fresh = await run(apply)
  inspect = main.current
  output = clean
  const outcomes = await Promise.all([run(apply, fresh.approval), run(apply, fresh.approval)])
  inspect = undefined
  const completed = outcomes.find(item => item.status === "saved" && !item.problem)
  assert(completed, JSON.stringify(outcomes.map(item => [item.status, item.problem])))
  assert.equal(completed.decision.revision, 3)
  assert.equal(Object.keys(completed.decision.numbers).length, 2)
  assert.equal(calls.length, 2)
  assert.equal(calls[1].body.input, fresh.input)
  assert.equal(calls[1].body.instructions, fresh.instructions)
  assert.equal(calls[1].atDispatch.revision, 3)
  assert.deepEqual(calls[1].atDispatch.draft, draft(agreed))
  const recheck = { ...apply, action: "recheck", revision: 3 }
  assert.equal((await run(recheck)).status, "duplicate")
  await run(apply, fresh.approval)
  assert.equal(calls.length, 2)
  const history = await main.history()
  assert.equal(history.length, 4)
  assert.deepEqual(history[1].review.findings[0].edits.map(e => e.appliedRevision), [3, 3])
  assert.deepEqual(history[3].review.task, { kind: "recheck", turn: turn.turnId, finding: apply.finding, revision: 2 })
  assert.equal(history[3].usage.revision, 3)
  assert.deepEqual(history[3].review.findings, [])
  assert.deepEqual(await main.proposals("acceptance"), [])
  for (const clause of order.slice(0, 2)) {
    const proposals = await main.proposals(clause)
    assert.deepEqual(proposals.map(p => p.status), ["accepted"])
    assert(!JSON.stringify(proposals).includes(conflict.risk))
  }

  const clarification = await fixture()
  output = { summary: "Decision needed.", findings: [{ ...conflict, question: "Which deadline was agreed?", edits: [] }] }
  const open = { ...clarification.repair, goal: "Resolve the payment inconsistency." }
  const response = await clarification.run(open, (await clarification.run(open)).approval)
  assert.equal(response.status, "answered")
  const question = response.conversation.messages.at(-1)
  assert.equal(question.review.findings[0].question, output.findings[0].question)
  assert.notEqual((await clarification.run(clarification.apply(question))).status, "preview")
  const declined = clarification.apply(await clarification.discover())
  const offer = await clarification.run(declined)
  assert.equal(offer.status, "preview")
  const { turn: id, finding, conversation, revision } = declined
  const count = calls.length
  assert.equal((await decideReviewFinding(pool, clarification.scope, {
    conversation, turn: id, finding, revision, status: "rejected", reason: "Leave the deadlines for negotiation.",
  })).status, "saved")
  assert.notEqual((await clarification.run(declined, offer.approval)).status, "saved")
  assert.equal((await clarification.current()).revision, 2)
  assert.equal(calls.length, count)

  const changed = await fixture()
  const choice = changed.apply(await changed.discover())
  const price = await changed.run(choice)
  assert.equal(price.status, "preview")
  const before = calls.length
  assert.equal((await changed.save([...original.slice(0, 2), "Deposit due immediately."])).status, "saved")
  assert.equal((await changed.run(choice, price.approval)).status, "stale")
  assert.deepEqual(await changed.proposals("services"), [])
  assert.equal(calls.length, before)

  // A collision on the last shared edit must roll back its sibling before any recheck.
  const collision = await fixture()
  const group = await collision.discover()
  const accept = collision.apply(group)
  const candidate = await collision.run(accept)
  assert.equal(candidate.status, "preview")
  const last = group.review.findings[0].edits[1]
  const inserted = await recordClauseProposal(pool, collision.scope, { ...last, revision: 2, range: last,
    scenario: "", sources: [], replacement: "Different payment terms." })
  assert.equal(inserted.status, "saved")
  const prior = calls.length
  assert.notEqual((await collision.run(accept, candidate.approval)).status, "saved")
  assert.equal((await collision.current()).revision, 2)
  assert.deepEqual(await collision.proposals("services"), [])
  assert.equal(calls.length, prior)

  // Start from a regular consistency review. A recheck cannot prescribe further edits,
  // even if their anchors match the newly committed text.
  const retry = await fixture()
  output = discovery
  const existing = await retry.review((await retry.review()).approval)
  assert.equal(existing.status, "answered")
  const source = existing.conversation.messages.at(-1)
  assert.equal(source.review.task, undefined)
  const action = retry.apply(source)
  const estimate = await retry.run(action)
  assert.equal(estimate.status, "preview")
  output = { ...discovery, findings: [{ ...conflict, evidence: evidence(agreed),
    edits: [{ ...conflict.edits[0], original: agreed[0], replacement: original[0] }] }] }
  const incomplete = await retry.run(action, estimate.approval)
  assert.equal(incomplete.status, "saved")
  assert.equal(incomplete.problem, "invalidReview")
  assert.equal(incomplete.pence, 1)
  assert.equal((await retry.current()).revision, 3)
  assert.equal((await retry.history()).length, 2)
  const atFailure = calls.length
  await retry.run(action, estimate.approval)
  assert.equal(calls.length, atFailure)
  const follow = { ...action, action: "recheck", revision: 3 }
  const repeat = await retry.run(follow)
  assert.equal(repeat.status, "preview")
  assert.equal(repeat.input, estimate.input)
  assert.equal(calls.length, atFailure)
  output = { summary: "Check when the clock starts.", findings: [{ ...conflict, kind: "risk", evidence: evidence(agreed),
    edits: [], question: "When is an invoice received?" }] }
  const result = await retry.run(follow, repeat.approval)
  assert.equal(result.status, "answered")
  const remaining = result.conversation.messages.at(-1).review
  assert.equal(remaining.task.finding, action.finding)
  assert.equal(remaining.findings[0].kind, "risk")
  assert.equal((await retry.current()).revision, 3)
  assert.equal((await retry.proposals("services")).length, 1)
  assert.equal(calls.length, atFailure + 1)

  // Withdrawal while the provider is running cannot undo a committed correction
  // or publish the withheld answer. The organisation still owes the known cost.
  const revoked = await fixture()
  const applyOnce = revoked.apply(await revoked.discover())
  const quoted = await revoked.run(applyOnce)
  assert.equal(quoted.status, "preview")
  output = clean
  inspect = () => grant({ purposes: ["review"] })
  const withheld = await revoked.run(applyOnce, quoted.approval)
  inspect = undefined
  assert.equal(withheld.status, "saved")
  assert.equal(withheld.problem, "withheld")
  assert.equal(withheld.pence, 1)
  assert.equal((await revoked.current()).revision, 3)
  assert.equal((await revoked.history()).length, 2)
  const usage = await readAiPolicy(pool, project)
  assert.equal(usage.spentPence, calls.length)
  assert.equal(usage.reservedPence, 0)
} finally {
  transport.mock.restore()
  await pool.end()
}
