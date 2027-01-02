// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mock } from "node:test"
import { Pool } from "pg"
import { disabledAiPolicy } from "../../../src/lib/ai-policy.ts"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import {
  answerDocumentConversation, openDocumentConversations, startDocumentConversation,
} from "../../../src/server/document-conversations.ts"
import { runModelQuestion } from "../../../src/server/model-chat.ts"
import { listOrganisations } from "../../../src/server/organisations.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { issueProjectInvitation, registerProjectInvitee } from "../../../src/server/project-invitations.ts"
import { createProject } from "../../../src/server/projects.ts"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const pair = question => ({ question, answer: "Synthetic reply to " + question })
const requests = []
let withdraw
const transport = mock.method(globalThis, "fetch", async (url, options) => {
  requests.push({ url, body: options.body })
  const { model, input } = JSON.parse(options.body)
  const { question } = JSON.parse(input)
  if (question === "Incomplete request") return Response.json({ model, status: "incomplete" })
  if (withdraw) await withdraw()
  return Response.json({
    model, status: "completed", usage: { input_tokens: 75, input_tokens_details: { cached_tokens: 10 }, output_tokens: 20 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: pair(question).answer }] }],
  })
})

try {
  const [organisation] = await listOrganisations(pool, actorId)
  const owner = { actorId, organisationId: organisation.id, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, owner, owner.projectId, "Private conversations"))
  assert(await createContract(pool, owner, "Delivery agreement"))
  const paragraph = text => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] })
  const clauses = { services: paragraph("Dispatch in five days."), payment: paragraph("Payment on acceptance.") }
  const save = (base, order) => saveContract(pool, owner, { requestId: randomUUID(), base, draft: { order, clauses } })
  assert.equal((await save(1, ["services", "payment"])).status, "saved")
  const email = "history-editor@example.test"
  const invite = await issueProjectInvitation(pool, randomUUID(), owner, { id: randomUUID(), email, role: "editor" })
  assert(await registerProjectInvitee(pool, invite.token, {
    email, name: "History editor", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD,
  }))
  const person = (await listProjectAccess(pool, owner)).find(member => member.email === email)
  const editor = { ...owner, actorId: person.id }
  const grant = {
    enabled: true, provider: "openai", purposes: ["chat", "translation"], projectIds: [owner.projectId],
    fields: ["question", "clause", "document"], maxBytes: 16384, retentionDays: 30, monthlyPence: 1000, runPence: 50,
  }
  assert(await saveAiPolicy(pool, owner, 0, grant))
  const delivery = randomUUID()
  const billing = randomUUID()
  assert(await startDocumentConversation(pool, editor, delivery, "Delivery"))
  assert(await startDocumentConversation(pool, editor, billing, "Billing"))
  const reopen = async scope => (await openDocumentConversations(pool, scope)).find(item => item.id === delivery)
  const chat = { conversation: delivery, purpose: "chat", revision: 2, field: "question", question: "What next?" }
  const follow = { ...chat, includeHistory: true }
  const ask = (input, approval, scope = editor) => runModelQuestion(pool, scope, "synthetic-history-secret", input, approval)
  const send = async (input, scope = editor) => {
    const before = requests.length
    const plan = await ask(input, undefined, scope)
    assert.equal(plan.status, "preview")
    assert.equal(requests.length, before)
    const result = await ask(input, plan.approval, scope)
    assert.equal(result.status, "answered")
    assert.equal(requests.length, before + 1)
    const { url, body } = requests.at(-1)
    assert.equal(url, "https://api.openai.com/v1/responses")
    assert.equal(Buffer.byteLength(body), plan.bytes)
    assert.equal(JSON.parse(body).input, plan.input)
    assert.equal(result.conversation.id, input.conversation)
    const [user, reply] = result.conversation.messages.slice(-2)
    assert.deepEqual(user, { role: "user", id: plan.approval.split(".")[0], text: input.question.trim() })
    assert.equal(reply.text, pair(user.text).answer)
    return { plan, reply, conversation: result.conversation }
  }

  assert.deepEqual(await ask(follow), { status: "denied" })
  assert(await saveAiPolicy(pool, owner, 1, { ...grant, fields: [...grant.fields, "history"] }))
  assert.deepEqual(await ask({ ...chat, field: "history" }), { status: "denied" })
  assert.deepEqual(await ask(chat, undefined, owner), { status: "denied" })
  const first = await ask(chat)
  assert.equal(first.status, "preview")
  const unresolved = { ...chat, question: "Can we promise this?" }
  const clarify = { status: "denied", needsReference: true }
  const before = await readAiPolicy(pool, owner)
  assert.deepEqual(await ask(unresolved), clarify)
  assert.deepEqual(await ask(unresolved, first.approval), clarify)
  assert.deepEqual(await ask({ ...follow, question: "А что насчёт этого?" }), clarify)
  for (const question of ["What about it?", "Сравни эти фрагменты", "А что с этой цитатой?"]) {
    assert.deepEqual(await ask({ ...chat, question }), clarify)
    assert.deepEqual(await ask({ ...chat, question }, first.approval), clarify)
    assert.deepEqual(await ask({ ...follow, question }), clarify)
  }
  assert.deepEqual(await ask(unresolved, undefined, owner), { status: "denied" })
  const after = await readAiPolicy(pool, owner)
  assert.equal(after.spentPence, before.spentPence)
  assert.equal(after.reservedPence, before.reservedPence)
  for (const specific of [
    { field: "clause", clause: "services", quoteHead: 2 }, { field: "document" },
    { question: "Can we promise delivery in five days?" }, { purpose: "translation" },
  ]) assert.equal((await ask({ ...unresolved, ...specific })).status, "preview")
  assert.deepEqual(await ask({ ...chat, conversation: billing }, first.approval), { status: "expired" })
  assert.deepEqual(await ask(follow, first.approval), { status: "expired" })
  assert.deepEqual((await reopen(editor)).messages, [])
  assert.equal(requests.length, 0)

  const questions = Array.from({ length: 7 }, (_, index) => "Вопрос " + (index + 1))
  for (const question of questions.slice(0, 6)) await send({ ...chat, question })
  const stale = await ask(follow)
  assert.equal(stale.historyCount, 6)
  assert.deepEqual(await ask(unresolved), clarify)
  const withHistory = await ask({ ...unresolved, includeHistory: true })
  assert.equal(withHistory.status, "preview")
  assert.equal((await ask({ ...follow, question: "What about it?" })).status, "preview")
  assert.deepEqual(JSON.parse(withHistory.input).previous, questions.slice(0, 6).map(pair))
  assert.deepEqual(await ask({ ...unresolved, includeHistory: true, conversation: billing }), clarify)
  assert.deepEqual(await ask(unresolved, withHistory.approval), clarify)
  assert.equal(requests.length, 6)
  const seventh = { ...chat, question: questions[6] }
  const last = await send(seventh)
  assert.deepEqual(await ask(seventh, last.plan.approval), { status: "duplicate" })
  assert.deepEqual(await ask(follow, stale.approval), { status: "expired" })
  assert.equal(requests.length, 7)
  assert.deepEqual(await reopen(editor), last.conversation)
  assert.equal(await answerDocumentConversation(pool, editor, {
    id: last.conversation.messages.at(-2).id, conversation: delivery, text: seventh.question, revision: 2,
  }), null, "a provider exchange cannot pass as a local retry")

  // The owner can use the same session ID but cannot read this editor's exchanges.
  assert.equal(await reopen(owner), undefined)
  assert(await startDocumentConversation(pool, owner, delivery, "Owner only"))
  const own = await send({ ...follow, question: "Owner note" }, owner)
  assert.equal(own.plan.historyCount, 0)
  assert.equal(own.conversation.messages.length, 2)
  assert.equal((await send({ ...follow, conversation: billing, question: "Billing note" })).plan.historyCount, 0)
  assert.equal((await send({ ...follow, purpose: "translation", question: "Translate this" })).plan.historyCount, 0)
  const local = await answerDocumentConversation(pool, editor, {
    id: randomUUID(), conversation: delivery, text: "Show clause 1", revision: 2,
  })
  assert.match(local.messages.at(-1).text, /Dispatch in five days/)
  const quoted = await answerDocumentConversation(pool, editor, {
    id: randomUUID(), conversation: delivery, text: "Show my private quote", revision: 2,
    quotes: [{ clause: "payment", from: 1, to: 8 }], quoteHead: 2,
  })
  assert.match(quoted.messages.at(-1).text, /Payment/)
  const omitted = await ask(chat)
  assert.equal(omitted.historyCount, 0)
  assert.deepEqual(JSON.parse(omitted.input), { question: chat.question })
  const resumed = await send(follow)
  assert.equal(resumed.plan.historyCount, 6)
  assert.deepEqual(JSON.parse(resumed.plan.input), { question: chat.question, previous: questions.slice(1).map(pair) })
  assert.deepEqual(resumed.conversation.messages.slice(0, -2), quoted.messages)
  assert.doesNotMatch(requests.at(-1).body, /Payment|private quote/)

  // A colleague's save invalidates approval even while the editor still has the old draft open.
  const original = { ...chat, field: "clause", clause: "services", question: "  Explain delivery  " }
  const beforeSave = await ask(original)
  assert.equal(beforeSave.status, "preview")
  const whole = { ...chat, field: "document", conversation: billing }
  const earlier = await ask(whole)
  assert.equal(earlier.status, "preview")
  const billingBefore = (await openDocumentConversations(pool, editor)).find(item => item.id === billing)
  const sentBeforeSave = requests.length
  const costs = async () => {
    const { spentPence, reservedPence } = await readAiPolicy(pool, owner)
    return { spentPence, reservedPence }
  }
  const beforeCosts = await costs()
  // Also reproduce a save after the server has rebuilt the payload but before it admits the call.
  async function saveAtAdmission(input, approval, order) {
    let changed = false
    const interleaved = { async connect() {
      const client = await pool.connect()
      return {
        release: destroy => client.release(destroy),
        async query(sql, ...args) {
          if (!changed && sql === "BEGIN READ WRITE") {
            assert.equal((await save(input.revision, order)).status, "saved")
            changed = true
          }
          return client.query(sql, ...args)
        },
      }
    } }
    const racing = await runModelQuestion(interleaved, editor, "synthetic-history-secret", input, approval)
    assert(changed)
    assert.deepEqual(racing, { status: "expired" })
  }
  await saveAtAdmission(original, beforeSave.approval, ["payment", "services"])
  assert.deepEqual(await ask(original, beforeSave.approval), { status: "expired" })
  assert.deepEqual(await ask(original), { status: "expired" }, "the editor has yet to see the new revision")
  assert.deepEqual(await ask({ ...original, quoteHead: 2 }), { status: "expired" })
  for (const quoteHead of ["3", 1, 3.5, null, 2_147_483_648]) {
    assert.deepEqual(await ask({ ...original, quoteHead }), { status: "denied" })
  }
  assert.deepEqual(await ask({ ...chat, quoteHead: 3 }), { status: "denied" })
  assert.deepEqual(await ask({ ...whole, quoteHead: 3 }), { status: "denied" })
  const retained = { ...original, quoteHead: 3 }
  const historical = await ask(retained)
  assert.equal(historical.status, "preview")
  assert.equal(historical.input, beforeSave.input, "keep the original clause number after reordering")
  // MDL-001 The whole agreement always refers to the latest saved revision.
  assert.deepEqual(await ask(whole, earlier.approval), { status: "expired" })
  assert.deepEqual(await ask(whole), { status: "expired" })
  const updated = { ...whole, revision: 3 }
  const reordered = await ask(updated)
  assert.equal(reordered.status, "preview")
  assert.match(JSON.parse(reordered.input).agreement, /^1\. Fees and payment/)
  await saveAtAdmission(updated, reordered.approval, ["services", "payment"])
  // Restoring exactly the same wording must not restore an earlier approval.
  assert.deepEqual(await ask(retained), { status: "expired" })
  assert.deepEqual(await ask(retained, historical.approval), { status: "expired" })
  assert.deepEqual(await ask({ ...original, quoteHead: 4 }, historical.approval), { status: "expired" })
  assert.deepEqual(await ask(whole, earlier.approval), { status: "expired" })
  assert.equal(requests.length, sentBeforeSave)
  assert.deepEqual(await costs(), beforeCosts)
  assert.deepEqual(await reopen(editor), resumed.conversation)
  assert.deepEqual((await openDocumentConversations(pool, editor)).find(item => item.id === billing), billingBefore)
  const fresh = await send({ ...whole, revision: 4 })
  assert.equal(fresh.plan.input, earlier.input)
  assert.equal(fresh.reply.usage.revision, 4)
  // A fresh preview of the historical clause still uses its original wording and number.
  const clause = await send({ ...original, quoteHead: 4 })
  assert.deepEqual(JSON.parse(clause.plan.input), {
    question: "Explain delivery", agreement: "1. Scope of services\nDispatch in five days.",
  })
  assert.deepEqual(clause.reply.passages, [{ clause: "services", revision: 2, label: "1. Scope of services" }])
  const { createdAt, ...metadata } = clause.reply.usage
  assert.equal(new Date(createdAt).toISOString(), createdAt)
  assert.deepEqual(metadata, {
    provider: "OpenAI", route: "gpt-6.2-sol", model: "gpt-6.2-sol", depth: "auto",
    purpose: "chat", field: "clause", fields: ["question", "clause"], wholeSelection: false, quoteScopeChecked: true, historyCount: 0,
    revision: 2, inputTokens: 75, cachedTokens: 10, outputTokens: 20, pence: 1,
  })
  const child = await send({ ...follow, question: "Repeat delivery terms" })
  assert.deepEqual(JSON.parse(child.plan.input).previous.at(-1), pair("Explain delivery"))
  assert(child.reply.usage.fields.includes("clause"))
  // A previous question can be visible in chat but no longer eligible to supply context.
  const restricted = randomUUID()
  assert(await startDocumentConversation(pool, editor, restricted, "Printing terms"))
  await send({ ...original, revision: 4, conversation: restricted })
  const next = { ...unresolved, conversation: restricted, revision: 4, includeHistory: true }
  const allowed = await ask(next)
  assert.equal(allowed.status, "preview")
  assert.equal(allowed.historyCount, 1)
  const beforeWithdrawal = await costs()
  const beforeRequests = requests.length
  assert(await saveAiPolicy(pool, owner, 2, { ...grant, fields: ["question", "history"] }))
  assert.deepEqual(await ask(next), clarify)
  assert.deepEqual(await ask(next, allowed.approval), clarify)
  assert.deepEqual(await costs(), beforeWithdrawal)
  assert.equal(requests.length, beforeRequests)
  assert.equal((await openDocumentConversations(pool, editor)).find(item => item.id === restricted).messages.length, 2)
  const narrowed = await send({ ...follow, question: "Narrow request" })
  assert.deepEqual(JSON.parse(narrowed.plan.input).previous, [...questions.slice(2), chat.question].map(pair))
  assert(!narrowed.reply.usage.fields.includes("clause"))
  assert.equal((await readContract(pool, owner)).revision, 4)
  const incomplete = { ...chat, question: "Incomplete request" }
  const preview = await ask(incomplete)
  assert.equal(preview.status, "preview")
  assert.deepEqual(await ask(incomplete, preview.approval), { status: "uncertain" })
  assert.deepEqual(await reopen(editor), narrowed.conversation)

  // Withdraw during the request. Keep completed turns locally, never the withheld answer.
  const final = await ask(chat)
  assert.equal(final.status, "preview")
  withdraw = () => saveAiPolicy(pool, owner, 3, disabledAiPolicy())
  const count = requests.length
  assert.deepEqual(await ask(chat, final.approval), { status: "withheld" })
  assert.deepEqual(await ask(follow), { status: "denied" })
  assert.deepEqual(await reopen(editor), narrowed.conversation)
  assert.deepEqual(await reopen(owner), own.conversation)
  assert(await revokeProjectAccess(pool, owner, editor.actorId, person.grantVersion))
  assert.deepEqual(await openDocumentConversations(pool, editor), [])
  assert.equal(requests.length, count + 1)
} finally {
  transport.mock.restore()
  await pool.end()
}
