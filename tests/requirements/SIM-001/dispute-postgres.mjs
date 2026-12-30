// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mock } from "node:test"
import { Pool } from "pg"
import { saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { readAiUsage } from "../../../src/server/ai-usage.ts"
import { readClauseProposals } from "../../../src/server/clause-proposals.ts"
import { readClauseRationale } from "../../../src/server/clause-rationale.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { openDocumentConversations, startDocumentConversation } from "../../../src/server/document-conversations.ts"
import { runModelQuestion } from "../../../src/server/model-chat.ts"
import { listOrganisations } from "../../../src/server/organisations.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { issueProjectInvitation, registerProjectInvitee } from "../../../src/server/project-invitations.ts"
import { createProject } from "../../../src/server/projects.ts"
import { decideReviewFinding } from "../../../src/server/review-decisions.ts"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const calls = []
let output
const transport = mock.method(globalThis, "fetch", async (url, options) => {
  const body = JSON.parse(options.body)
  calls.push({ url, body })
  return Response.json({ model: body.model, status: "completed", usage: { input_tokens: 200, output_tokens: 300 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify(output) }] }] })
})

const paragraph = text => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] })
const payment = "The fee is due after approval."
const acceptance = "The work must be checked within ten days."
const setup = { profile: "nonPayment", protectedParty: "Supplier", opponent: "Client" }
const attack = { ...setup, focus: "payment" }
const dispute = {
  event: "An invoice remains unpaid.", assumption: "Suppose the work was delivered.",
  objective: "Delay payment by withholding approval.", claim: "The payment trigger has not occurred.",
  defence: "The review period has passed.", reply: "Review is distinct from approval.",
  missingEvidence: "A dated acceptance record.", counterRisk: "A refusal could delay the next delivery.",
  compromise: "Offer a private staggered settlement.", tradeOff: "Cash arrives later.",
}
const summary = "Silence could leave the payment date open."
const finding = { kind: "risk", severity: "high", party: "Supplier", title: "Uncertain payment trigger",
  risk: "The fee may remain outstanding.", question: "Who can authorise acceptance?", dispute,
  evidence: [{ clause: "1", quote: payment }], edits: [] }
const edit = { clause: "1", original: "after approval", replacement: "within seven days of written approval",
  reason: "Specify the payment interval and form of approval.", expectedEffect: "The due date can be calculated." }

try {
  const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
  const [org] = await listOrganisations(pool, actorId)
  const owner = { actorId, organisationId: org.id, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, owner, owner.projectId, "Synthetic dispute"))
  assert(await createContract(pool, owner, "Test agreement"))
  const email = "dispute-reviewer@example.test"
  const invite = await issueProjectInvitation(pool, randomUUID(), owner, { id: randomUUID(), email, role: "editor" })
  assert(await registerProjectInvitee(pool, invite.token, { email, name: "Reviewer", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD }))
  const editor = { ...owner, actorId: (await listProjectAccess(pool, owner)).find(member => member.email === email).id }
  const conversation = randomUUID()
  for (const scope of [owner, editor]) assert(await startDocumentConversation(pool, scope, conversation, "Private dispute"))
  const messages = async scope => (await openDocumentConversations(pool, scope)).find(c => c.id === conversation).messages
  const save = async (base, clauses) => assert.equal((await saveContract(pool, owner, {
    requestId: randomUUID(), base, draft: { order: Object.keys(clauses), clauses },
  })).status, "saved")
  const allow = async (version, purposes) => assert(await saveAiPolicy(pool, owner, version, {
    enabled: true, provider: "openai", purposes, fields: ["question", "document", "history"],
    projectIds: [owner.projectId], maxBytes: 16384, retentionDays: 30, monthlyPence: 1000, runPence: 500,
  }))
  const request = { purpose: "review", field: "document", conversation, revision: 3, consistency: true, attack,
    question: "Privately test a refusal to approve an invoice." }
  const ask = (input = request, approval) => runModelQuestion(pool, editor, "synthetic-secret", input, approval)
  const preview = async (input = request) => {
    const plan = await ask(input)
    assert.equal(plan.status, "preview")
    return plan
  }
  const send = async (findings, input = request, plan) => {
    const { approval, instructions, input: approved } = plan ?? await preview(input)
    output = { summary, findings }
    const before = calls.length
    const result = await ask(input, approval)
    assert.equal(calls.length, before + 1)
    assert.equal(calls.at(-1).body.input, approved)
    assert.equal(calls.at(-1).body.instructions, instructions)
    return result
  }
  await allow(0, ["review"])
  await save(1, { payment: paragraph(payment) })
  assert.equal((await ask({ ...request, revision: 2 })).status, "reviewScope")
  await save(2, { payment: paragraph(payment), acceptance: paragraph(acceptance) })
  for (const invalid of [{ profile: "unknown" }, { protectedParty: "" }, { opponent: " supplier " },
    { focus: "services" }, { focus: "1" }, { clientProfile: "private notes" }]) {
    assert.equal((await ask({ ...request, attack: { ...attack, ...invalid } })).status, "denied")
  }
  for (const patch of [{ includeHistory: true }, { consistency: undefined }, { agent: true }]) {
    assert.equal((await ask({ ...request, ...patch })).status, "denied")
  }
  const plan = await preview()
  assert.equal(plan.clauseCount, 2)
  assert.deepEqual(JSON.parse(plan.input), {
    question: request.question, attack: { ...setup, focus: "1" },
    agreement: [{ clause: "1", heading: "Fees and payment", text: payment },
      { clause: "2", heading: "Delivery and acceptance", text: acceptance }],
  })
  for (const change of [{ profile: "counsel" }, { focus: "acceptance" }, { opponent: "Supplier", protectedParty: "Client" }]) {
    assert.equal((await ask({ ...request, attack: { ...attack, ...change } }, plan.approval)).status, "expired")
  }
  assert.equal(calls.length, 0)
  const proposed = { ...finding, edits: [edit] }
  assert.equal((await send([proposed], request, plan)).status, "invalidReview")
  assert.equal((await ask(request, plan.approval)).status, "duplicate")
  assert.equal(calls.length, 1)
  const incomplete = { ...finding, dispute: { ...dispute, reply: "" } }
  const offTopic = { ...finding, evidence: [{ clause: "2", quote: acceptance }] }
  assert.equal((await send([finding, incomplete])).status, "invalidReview")
  assert.equal((await send([offTopic])).status, "invalidReview")
  assert.deepEqual(await messages(editor), [])

  const analysis = await send([finding])
  assert.equal(analysis.status, "answered")
  const reply = analysis.conversation.messages.at(-1)
  assert.deepEqual(reply.review.findings[0].dispute, dispute)
  assert.deepEqual(reply.review.findings[0].edits, [])
  assert.equal(reply.review.findings[0].evidence[0].clause, "payment")
  assert.equal(reply.review.findings[0].evidence[0].revision, 3)
  const whole = { ...request, attack: setup }
  assert.deepEqual(JSON.parse((await preview(whole)).input).attack, setup)
  assert.equal((await send([offTopic], whole)).status, "answered")
  const ordinary = await preview({ ...request, consistency: undefined, attack: undefined, question: "Check the terms.", includeHistory: true })
  assert.equal(ordinary.historyCount, 0)
  assert(!ordinary.input.includes(summary) && !ordinary.input.includes(request.question))

  await allow(1, ["review", "drafting"])
  const leaking = { ...proposed, edits: [{ ...edit, reason: request.question }] }
  assert.equal((await send([leaking])).status, "invalidReview")
  assert(!(await messages(editor)).some(message => message.review?.findings.some(f => f.edits.length)))
  const result = await send([proposed])
  assert.equal(result.status, "answered")
  const turn = result.conversation.messages.at(-1)
  const [challenge] = turn.review.findings
  assert.equal(challenge.edits[0].status, "pending")
  assert.equal(challenge.question, finding.question)
  const proposals = async () => (await readClauseProposals(pool, owner, { clause: "payment" })).entries
  assert.deepEqual(await proposals(), [])
  assert.equal((await readContract(pool, owner)).revision, 3)
  const decision = { conversation, turn: turn.turnId, finding: challenge.id, revision: 3, status: "accepted" }
  assert.equal((await decideReviewFinding(pool, owner, decision)).status, "unavailable")
  const saved = await decideReviewFinding(pool, editor, decision)
  assert.equal(saved.status, "saved")
  assert.equal(saved.revision, 4)
  assert.deepEqual(await decideReviewFinding(pool, editor, decision), saved)
  const reopened = (await messages(editor)).at(-1).review
  const { focusLabel, ...stored } = reopened.attack
  assert.deepEqual(stored, attack)
  if (focusLabel !== undefined) assert.match(focusLabel, /Fees and payment/u)
  assert.deepEqual(reopened.findings[0].dispute, dispute)
  assert.equal(reopened.findings[0].edits[0].status, "accepted")
  assert.deepEqual(await messages(owner), [])
  const contract = await readContract(pool, owner)
  assert.deepEqual(contract.draft.clauses.payment, paragraph(payment.replace(edit.original, edit.replacement)))
  const shared = await proposals()
  assert.equal(shared.length, 1)
  assert.equal(shared[0].number, saved.numbers[challenge.edits[0].id])
  const rationale = await readClauseRationale(pool, owner, { clause: "payment", revision: 4 })
  assert.equal(rationale.entries[0].reason, shared[0].reason)
  const usage = await readAiUsage(pool, owner)
  assert.equal(calls.length, 7)
  assert.equal(usage.totals.count, calls.length)
  assert.equal(usage.reservedPence, 0)
  assert(usage.spentPence > 0)
  const publicRecord = JSON.stringify({ shared, rationale, usage, draft: contract.draft })
  for (const privateText of [request.question, summary, ...Object.values(setup), finding.risk, finding.question, ...Object.values(dispute)]) {
    assert(!publicRecord.includes(privateText), privateText)
  }
} finally {
  transport.mock.restore()
  await pool.end()
}
