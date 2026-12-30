// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mock } from "node:test"
import { Pool } from "pg"
import { decideAgentEdit } from "../../../src/server/agent-decisions.ts"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { readClauseProposals } from "../../../src/server/clause-proposals.ts"
import { readClauseRationale } from "../../../src/server/clause-rationale.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { openDocumentConversations, startDocumentConversation } from "../../../src/server/document-conversations.ts"
import { runModelQuestion } from "../../../src/server/model-chat.ts"
import { listOrganisations } from "../../../src/server/organisations.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { issueProjectInvitation, registerProjectInvitee } from "../../../src/server/project-invitations.ts"
import { createProject } from "../../../src/server/projects.ts"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const requests = []
let answer
const transport = mock.method(globalThis, "fetch", async (url, options) => {
  const body = JSON.parse(options.body)
  requests.push({ url, body })
  return Response.json({
    model: body.model, status: "completed", usage: { input_tokens: 75, output_tokens: 20 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify(answer) }] }],
  })
})

try {
  const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
  const [organisation] = await listOrganisations(pool, actorId)
  const owner = { actorId, organisationId: organisation.id, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, owner, owner.projectId, "Agent reviews"))
  assert(await createContract(pool, owner, "Delivery agreement"))
  const source = "Deliver the work within five days by courier after approval."
  const payment = "Invoice on receipt."
  const paragraph = text => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] })
  const save = async (base, text) => {
    const draft = { order: ["services", "payment"], clauses: { services: paragraph(text), payment: paragraph(payment) } }
    const result = await saveContract(pool, owner, { requestId: randomUUID(), base, draft })
    assert.equal(result.status, "saved")
    assert.equal(result.revision, base + 1)
  }
  await save(1, source)
  const email = "agent-editor@example.test"
  const invitation = await issueProjectInvitation(pool, randomUUID(), owner, { id: randomUUID(), email, role: "editor" })
  assert(await registerProjectInvitee(pool, invitation.token, { email, name: "Agent editor", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD }))
  const person = (await listProjectAccess(pool, owner)).find(member => member.email === email)
  const editor = { ...owner, actorId: person.id }
  assert(await saveAiPolicy(pool, owner, 0, {
    enabled: true, provider: "openai", purposes: ["chat", "drafting"], projectIds: [owner.projectId],
    fields: ["question", "clause", "document"], maxBytes: 16384, retentionDays: 30, monthlyPence: 1000, runPence: 50,
  }))
  const conversation = randomUUID()
  assert(await startDocumentConversation(pool, editor, conversation, "Private terms"))
  assert(await startDocumentConversation(pool, owner, conversation, "Same ID, different author"))
  const reopen = async (scope = editor) => (await openDocumentConversations(pool, scope)).find(item => item.id === conversation).messages
  const proposals = async () => (await readClauseProposals(pool, owner, { clause: "services" })).entries
  const ask = (input, approval) => runModelQuestion(pool, editor, "synthetic-agent-secret", input, approval)
  const input = { agent: true, purpose: "drafting", revision: 2, conversation, question: "Private negotiating position", field: "clause", clause: "services" }
  const whole = { ...input, field: "document", clause: undefined }
  const ordinary = { ...input, agent: false }
  const edit = (original, replacement, clause = "1") => ({
    clause, original, replacement, reason: "Clarify " + original, expectedEffect: "Specify " + replacement,
  })
  const edits = [edit("Deliver", "The Supplier must deliver"), edit("five days", "three days"),
    edit("courier", "email"), edit("approval", "signature")]
  const plan = await ask(input)
  assert.equal(plan.status, "preview")
  assert.deepEqual(JSON.parse(plan.input), {
    question: input.question, agreement: [{ clause: "1", heading: "Scope of services", text: source }],
  })
  assert.deepEqual(await ask({ ...input, purpose: "chat" }), { status: "denied" })
  assert.deepEqual(await ask({ ...whole, field: "question" }), { status: "denied" })
  assert.deepEqual(await ask(ordinary, plan.approval), { status: "expired" })
  assert.deepEqual(await ask(whole, plan.approval), { status: "expired" })
  assert.equal(requests.length, 0)

  // The second quote is real but outside the authorised selection. Charge once and withhold the entire reply.
  answer = { summary: "Out of scope", edits: [edits[0], edit("receipt", "delivery", "2")] }
  assert.deepEqual(await ask(input, plan.approval), { status: "invalidEdits" })
  assert.deepEqual(await ask(input, plan.approval), { status: "duplicate" })
  assert.equal((await readAiPolicy(pool, owner)).spentPence, 1)
  assert.deepEqual(await reopen(), [])
  assert.deepEqual(await proposals(), [])

  const send = async (question, response) => {
    const preview = await ask(question)
    assert.equal(preview.status, "preview")
    answer = response
    const result = await ask(question, preview.approval)
    assert.equal(result.status, "answered")
    assert.equal(requests.at(-1).url, "https://api.openai.com/v1/responses")
    assert.equal(requests.at(-1).body.input, preview.input)
    return result.conversation.messages.at(-1)
  }
  const changes = { summary: "Private summary", edits }
  const prose = await send(ordinary, changes)
  assert.equal(prose.edits, undefined)
  assert.equal(prose.text, JSON.stringify(changes))
  const clarification = await send(whole, { summary: "Which deadline applies?", edits: [] })
  assert.deepEqual(clarification.edits, [])
  const reply = await send(input, changes)
  assert.equal(reply.text, changes.summary)
  assert.equal(reply.usage.revision, 2)
  assert.deepEqual(reply.edits.map(item => item.status), Array(4).fill("pending"))
  assert.deepEqual((await reopen()).at(-1), reply)
  assert.deepEqual(await reopen(owner), [])
  assert.deepEqual(await proposals(), [])
  assert.equal((await readContract(pool, owner)).revision, 2)
  const staleApproval = await ask(input)
  const decide = (value, scope = editor) => decideAgentEdit(pool, scope, value)
  const accept = (index, revision) => ({ conversation, turn: reply.turnId, edit: reply.edits[index].id, status: "accepted", revision })
  const first = accept(0, 2)
  assert.deepEqual(await decide(first, owner), { status: "unavailable" })
  assert.deepEqual(await decide({ ...first, turn: clarification.turnId }), { status: "unavailable" })
  assert.deepEqual(await decide({ ...first, replacement: "Replace everything" }), { status: "invalid" })
  assert.deepEqual(await decide({ ...first, status: "rejected" }), { status: "invalid" })
  assert.deepEqual(await proposals(), [])

  const accepted = { status: "saved", number: 1, revision: 3 }
  assert.deepEqual(await decide(first), accepted)
  assert.deepEqual(await decide(first), accepted)
  assert.deepEqual(await decide({ ...first, status: "rejected", reason: "Reverse the choice" }), { status: "stale" })
  assert.deepEqual(await ask(input, staleApproval.approval), { status: "denied" })
  assert.deepEqual(await decide(accept(1, 2)), { status: "stale" })
  assert.equal((await proposals()).length, 1)
  assert.deepEqual(await decide(accept(1, 3)), { status: "saved", number: 2, revision: 4 })
  const revised = "The Supplier must deliver the work within three days by courier after approval."
  assert.deepEqual((await readContract(pool, owner)).draft.clauses.services, paragraph(revised))
  const reject = { ...accept(2, 4), status: "rejected", reason: "The client requires a paper copy." }
  const rejected = { status: "saved", number: 3, revision: null }
  assert.deepEqual(await decide(reject), rejected)
  assert.deepEqual(await decide(reject), rejected)
  assert.deepEqual(await decide({ ...reject, reason: "Changed reason" }), { status: "stale" })
  assert.equal((await readContract(pool, owner)).revision, 4)
  const team = await proposals()
  assert.deepEqual(team.map(p => [p.number, p.status, p.revision]), [[3, "rejected", 2], [2, "accepted", 3], [1, "accepted", 2]])
  assert.equal(team[0].dispositionReason, reject.reason)
  assert.equal(team[1].from, revised.indexOf("three days") + 1)
  assert.equal(team[1].author, "Agent editor")
  assert.equal(team[1].reason, "AI · " + reply.usage.model + " — " + edits[1].reason)
  assert(!JSON.stringify(team).includes("Private"))
  const rationale = await readClauseRationale(pool, owner, { clause: "services", revision: 4 })
  assert.equal(rationale.entries.length, 3)
  assert.equal(rationale.entries.find(entry => entry.outcome === "declined").reason, reject.reason)
  const resolved = (await reopen()).at(-1)
  assert.deepEqual(resolved.edits.map(item => [item.status, item.proposalNumber, item.appliedRevision]), [
    ["accepted", 1, 3], ["accepted", 2, 4], ["rejected", 3, undefined], ["pending", undefined, undefined],
  ])
  assert.deepEqual(await reopen(owner), [])

  // An intervening manual change still matters if the exact wording is later restored.
  await save(4, revised.replace("approval", "inspection"))
  assert.deepEqual(await decide(accept(3, 5)), { status: "stale" })
  await save(5, revised)
  assert.deepEqual(await decide(accept(3, 6)), { status: "stale" })
  assert.deepEqual(await proposals(), team)
  assert.deepEqual((await reopen()).at(-1), resolved)
  assert(await revokeProjectAccess(pool, owner, editor.actorId, person.grantVersion))
  assert.deepEqual(await decide(accept(3, 6)), { status: "unavailable" })
  assert.deepEqual(await openDocumentConversations(pool, editor), [])
  assert.equal((await readContract(pool, owner)).revision, 6)
  const ledger = await readAiPolicy(pool, owner)
  assert.equal(requests.length, 4)
  assert.equal(ledger.spentPence, 4)
  assert.equal(ledger.reservedPence, 0)
} finally {
  transport.mock.restore()
  await pool.end()
}
