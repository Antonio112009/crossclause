// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mock } from "node:test"
import { Pool } from "pg"
import { decideAgentEdit } from "../../../src/server/agent-decisions.ts"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { readClauseProposals, recordClauseProposal } from "../../../src/server/clause-proposals.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { openDocumentConversations, startDocumentConversation } from "../../../src/server/document-conversations.ts"
import { runModelQuestion } from "../../../src/server/model-chat.ts"
import { listOrganisations } from "../../../src/server/organisations.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { issueProjectInvitation, registerProjectInvitee } from "../../../src/server/project-invitations.ts"
import { createProject } from "../../../src/server/projects.ts"
import { decideReviewFinding } from "../../../src/server/review-decisions.ts"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
let output
const calls = []
const transport = mock.method(globalThis, "fetch", async (url, options) => {
  const body = JSON.parse(options.body)
  calls.push({ url, body })
  return Response.json({ model: body.model, status: "completed", usage: { input_tokens: 150, output_tokens: 150 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify(output) }] }] })
})

const order = ["services", "payment", "acceptance", "termination", "confidentiality", "definitions"]
const texts = ["Pay in 20 days.", "Pay in 30 days.", "Inspect in 5 days.", "Inspect in 6 days.",
  "Retain records for 2 years.", "Retain records for 3 years."]
const paragraph = text => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] })
const draft = { order, clauses: Object.fromEntries(order.map((id, i) => [id, paragraph(texts[i])])) }
const group = (start, replacement) => {
  const evidence = texts.slice(start, start + 2).map((quote, i) => ({ clause: String(start + i + 1), quote }))
  return { kind: "contradiction", severity: "high", title: "Mismatch", risk: "Private risk assessment", party: "Supplier",
    question: "", evidence, edits: evidence.map(({ clause, quote }) => ({
      clause, original: quote, replacement, reason: "Align the two clauses.", expectedEffect: "One period applies.",
    })) }
}
const payment = group(0, "Pay in 14 days.")
const inspection = group(2, "Inspect in 7 days.")
const retention = group(4, "Retain records for 4 years.")
const summary = "Private summary"

try {
  const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
  const [org] = await listOrganisations(pool, actorId)
  const owner = { actorId, organisationId: org.id, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, owner, owner.projectId, "Synthetic obligations"))
  assert(await createContract(pool, owner, "Agreement"))
  const email = "contract-editor@example.test"
  const invitation = await issueProjectInvitation(pool, randomUUID(), owner, { id: randomUUID(), email, role: "editor" })
  assert(await registerProjectInvitee(pool, invitation.token, { email, name: "Reviewer", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD }))
  const member = (await listProjectAccess(pool, owner)).find(person => person.email === email)
  const editor = { ...owner, actorId: member.id }
  const conversation = randomUUID()
  for (const scope of [owner, editor]) assert(await startDocumentConversation(pool, scope, conversation, "Private review"))
  const save = async (base, value) => {
    const result = await saveContract(pool, owner, { requestId: randomUUID(), base, draft: value })
    assert.equal(result.status, "saved")
    assert.equal(result.revision, base + 1)
  }
  const grant = { enabled: true, provider: "openai", purposes: ["review", "drafting"], fields: ["question", "document", "history"],
    projectIds: [owner.projectId], maxBytes: 16384, retentionDays: 30, monthlyPence: 1000, runPence: 500 }
  let version = 0
  const allow = async changes => assert(await saveAiPolicy(pool, owner, version++, { ...grant, ...changes }))
  const messages = async (scope = editor) => (await openDocumentConversations(pool, scope)).find(c => c.id === conversation).messages
  const request = { consistency: true, purpose: "review", field: "document", conversation, revision: 2, question: "Private instructions" }
  const ask = (input = request, approval) => runModelQuestion(pool, editor, "synthetic-secret", input, approval)
  const decide = (input, scope = editor) => decideReviewFinding(pool, scope, input)
  const proposals = async clause => (await readClauseProposals(pool, owner, { clause })).entries
  await save(1, { order: ["services"], clauses: { services: draft.clauses.services } })
  await allow({ fields: ["question", "clause"] })
  assert.equal((await ask()).status, "denied")
  await allow({ purposes: ["drafting"] })
  assert.equal((await ask()).status, "denied")
  await allow({ maxBytes: 120 })
  assert.equal((await ask()).status, "reviewScope")
  await save(2, draft)
  assert.equal((await ask()).status, "denied")
  request.revision = 3
  assert.equal((await ask()).status, "size")
  await allow({ runPence: 1 })
  assert.equal((await ask()).status, "budget")
  await allow({ purposes: ["review"] })
  for (const patch of [{ consistency: "true" }, { agent: true }, { includeHistory: true }, { field: "clause", clause: "payment" },
    { research: "payment" }, { conversation: randomUUID() }, { purpose: "drafting" }, { findings: [] }]) {
    assert.equal((await ask({ ...request, ...patch })).status, "denied")
  }
  const restricted = await ask()
  assert.equal(restricted.status, "preview")
  assert.equal(restricted.clauseCount, 6)
  assert.equal(restricted.model, "gpt-6.3-astra")
  assert.equal((await ask({ ...request, consistency: undefined }, restricted.approval)).status, "expired")
  assert.equal(calls.length, 0)
  output = { summary, findings: [payment] }
  assert.equal((await ask(request, restricted.approval)).status, "invalidReview")
  assert.equal((await ask(request, restricted.approval)).status, "duplicate")
  assert.equal(calls.length, 1)
  assert.deepEqual(await messages(), [])
  const usage = await readAiPolicy(pool, owner)
  assert(usage.spentPence > 0 && usage.reservedPence === 0)
  const send = async findings => {
    output = { summary, findings }
    const preview = await ask()
    assert.equal(preview.status, "preview")
    const result = await ask(request, preview.approval)
    assert.equal(result.status, "answered")
    return result.conversation.messages.at(-1)
  }
  const noEdit = await send([{ ...payment, edits: [], question: "Which period was agreed?" }])
  assert.deepEqual(noEdit.review.findings[0].edits, [])
  assert.equal(noEdit.usage.purpose, "review")
  assert.equal((await send([])).review.findings.length, 0)
  const ordinary = await ask({ ...request, consistency: undefined, includeHistory: true })
  assert.equal(ordinary.historyCount, 0)
  assert(!ordinary.input.includes(summary))
  const old = await ask()
  await allow({})
  assert.equal((await ask(request, old.approval)).status, "expired")
  const conflict = await send([payment])
  // A collision on the second proposal must roll back the first as well.
  const collision = conflict.review.findings[0]
  const last = collision.edits[1]
  const inserted = await recordClauseProposal(pool, owner, { ...last, revision: 3, range: last, scenario: "", sources: [],
    replacement: "Other proposal." })
  assert.equal(inserted.status, "saved")
  const decision = (turn, finding, revision = 3) => ({ conversation, turn: turn.turnId, finding: finding.id, revision, status: "accepted" })
  assert.notEqual((await decide(decision(conflict, collision))).status, "saved")
  assert.deepEqual(await proposals("services"), [])
  assert.equal((await readContract(pool, owner)).revision, 3)

  const dependent = { ...retention, evidence: [retention.evidence[0], payment.evidence[1]],
    edits: [{ ...retention.edits[0], original: "Retain", replacement: "Keep" }] }
  const reply = await send([payment, inspection, dependent])
  const [first, second, third] = reply.review.findings
  const accept = decision(reply, first)
  const pending = await send([retention])
  const plan = await ask()
  assert.equal((await decide(accept, owner)).status, "unavailable")
  assert.equal((await decide({ ...accept, edits: first.edits.slice(0, 1) })).status, "invalid")
  assert.equal((await decide({ ...accept, status: "rejected" })).status, "invalid")
  const { finding, ...individual } = accept
  assert.equal((await decideAgentEdit(pool, editor, { ...individual, edit: first.edits[0].id })).status, "unavailable")
  assert.deepEqual(await messages(owner), [])
  assert.deepEqual(await proposals("services"), [])
  const reject = { ...decision(pending, pending.review.findings[0]), status: "rejected", reason: "Requires approval." }
  const rejected = await decide(reject)
  assert.equal(rejected.status, "saved")
  assert.equal(rejected.revision, null)
  assert.deepEqual(await decide(reject), rejected)
  assert.equal((await decide({ ...reject, reason: "Different reason" })).status, "stale")
  assert.equal((await readContract(pool, owner)).revision, 3)
  const [accepted, replay] = await Promise.all([decide(accept), decide(accept)])
  assert.equal(accepted.status, "saved")
  assert.equal(accepted.revision, 4)
  assert.deepEqual(replay, accepted)
  assert.equal(Object.keys(accepted.numbers).length, 2)
  assert.equal((await ask(request, plan.approval)).status, "denied")
  assert.equal((await decide({ ...accept, status: "rejected", reason: "Undo" })).status, "stale")
  assert.equal((await decide(decision(reply, third, 4))).status, "stale")
  assert.equal((await decide(decision(reply, second, 3))).status, "stale")
  const other = await decide(decision(reply, second, 4))
  assert.equal(other.status, "saved")
  assert.equal(other.revision, 5)
  assert.deepEqual(await decide(accept), accepted)
  const saved = await readContract(pool, owner)
  assert.equal(saved.revision, 5)
  assert.deepEqual(saved.draft.clauses.acceptance, paragraph("Inspect in 7 days."))
  assert.deepEqual(saved.draft.clauses.payment, paragraph("Pay in 14 days."))
  assert.deepEqual(saved.draft.clauses.confidentiality, draft.clauses.confidentiality)
  const reopened = await messages()
  const statuses = turn => reopened.find(message => message.turnId === turn.turnId).review.findings
    .map(group => group.edits.map(edit => edit.status))
  assert.deepEqual(statuses(reply), [["accepted", "accepted"], ["accepted", "accepted"], ["pending"]])
  assert.deepEqual(statuses(pending), [["rejected", "rejected"]])
  const team = await proposals("services")
  assert.equal(team.length, 1)
  assert.equal(team[0].author, "Reviewer")
  assert(!JSON.stringify(team).includes("Private"))
  assert.deepEqual(await messages(owner), [])
  request.revision = 5
  const current = await send([retention])
  const late = decision(current, current.review.findings[0], 6)
  await save(5, { ...saved.draft, clauses: { ...saved.draft.clauses, services: paragraph("Changed unrelated clause.") } })
  assert.equal((await decide(late)).status, "stale")
  assert.equal((await proposals("confidentiality")).length, 1)
  assert(await revokeProjectAccess(pool, owner, editor.actorId, member.grantVersion))
  assert.equal((await decide(late)).status, "unavailable")
  assert.deepEqual(await openDocumentConversations(pool, editor), [])
  assert.equal((await readContract(pool, owner)).revision, 6)
  assert.equal((await readAiPolicy(pool, owner)).reservedPence, 0)
  assert.equal(calls.length, 7)
} finally {
  transport.mock.restore()
  await pool.end()
}
