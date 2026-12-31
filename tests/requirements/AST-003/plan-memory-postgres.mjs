// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { runChatReviewPlan } from "../../../src/server/chat-review-plan.ts"
import { createOrganisationClient, linkProjectClient } from "../../../src/server/clients.ts"
import { runContractTest } from "../../../src/server/contract-tests.ts"
import { createContract, saveContract } from "../../../src/server/contracts.ts"
import { openDocumentConversations, startDocumentConversation } from "../../../src/server/document-conversations.ts"
import { listOrganisations, withOrganisationRead, withOrganisationWrite } from "../../../src/server/organisations.ts"
import { manageMemory } from "../../../src/server/party-memory.ts"
import { planMemoryResult, resolvePlanMemory } from "../../../src/server/plan-memory.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const paragraph = text => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] })
const ref = ({ id, version }) => ({ id, version })
try {
  const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const scope = { actorId, organisationId, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Memory checks"))
  assert(await createContract(pool, scope, "Office services"))
  const draft = { order: ["services", "payment"], clauses: {
    services: paragraph("The supplier must hold insurance."), payment: paragraph("Pay invoices on receipt."),
  } }
  assert.equal((await saveContract(pool, scope, { base: 1, draft, requestId: randomUUID() })).revision, 2)
  const statement = { text: "Страховка оформлена до 2027 года.", source: "Board papers", kind: "confirmed" }
  const original = { ...statement, clientId: null }
  const save = async (fact, pin) => {
    const result = await manageMemory(pool, scope, { action: "remember", fact, ...(pin && { ref: pin }) })
    assert.equal(result.status, "memory")
    return ref(result.facts.find(entry => entry.text === fact.text))
  }
  const company = await save(original)
  const other = await save({ ...original, kind: "hypothetical", text: "Parts are kept offshore." })
  const clientId = randomUUID()
  assert(await createOrganisationClient(pool, scope, clientId, "Example client"))
  assert(await linkProjectClient(pool, scope, clientId))
  const customer = await save({ ...original, clientId, text: "Payment under review." })
  const resolve = (refs, target = scope) => withOrganisationRead(pool, target, client => resolvePlanMemory(client, target, refs))
  const lock = refs => withOrganisationWrite(pool, scope, client => resolvePlanMemory(client, scope, refs, true))
  for (const invalid of [null, [], [customer], [company, customer], [company, company], [company, { ...company, version: 2 }],
    [{ ...company, source: "forged" }], Array.from({ length: 9 }, () => ({ id: randomUUID(), version: 1 }))]) {
    assert.equal(await resolve(invalid), null)
  }
  assert.equal(await resolve([company], { ...scope, actorId: randomUUID() }), null)
  const selected = [company, other]
  const initial = await resolve(selected)
  assert.deepEqual(await lock(selected), initial)
  assert.notEqual((await resolve(selected.toReversed())).binding, initial.binding)
  const result = planMemoryResult(draft, { locale: "en-GB", revision: 2 }, initial)
  assert.deepEqual(result.local, { checked: 2, attention: 1 })
  assert.deepEqual(result.passages.map(row => row.clause), ["services"])
  assert.match(result.answer, /No matching wording/)
  assert.match(result.answer, /Hypothetical/)
  const conversation = randomUUID()
  assert(await startDocumentConversation(pool, scope, conversation, "Check company facts"))
  const request = { conversation, revision: 2, goal: "Compare company memory", locale: "en-GB",
    role: "supplier", profile: "difficult", steps: ["memory", "integrity"], memory: selected }
  const run = (input, dispatch) => runChatReviewPlan(pool, scope, "local-test", input, dispatch)
  const quote = await run(request)
  assert.equal(quote.status, "preview")
  assert.equal(quote.maxPence, 0)
  const dispatch = { approval: quote.approval, index: 0 }
  assert.equal((await run({ ...request, memory: selected.toReversed() }, dispatch)).status, "expired")
  assert.equal((await run({ ...request, memory: [customer] }, dispatch)).status, "stale")
  const completed = await run(request, dispatch)
  assert.equal(completed.status, "completed")
  assert.equal(completed.pence, 0)
  assert.equal(completed.conversation.messages.at(-1).text, result.answer)
  assert.equal((await run(request, dispatch)).status, "duplicate")
  const reopened = await openDocumentConversations(pool, scope)
  assert.deepEqual(reopened.find(thread => thread.id === conversation), completed.conversation)
  for (const privateText of [company.id, other.id, statement.source, statement.text, "offshore", "Payment under review"]) {
    assert(!JSON.stringify([quote, reopened]).includes(privateText))
  }

  // A saved test is a separate source of relevance, not a keyword match.
  const definition = { title: "Do not copy this title", clause: "payment", baseline: 2, role: "supplier",
    expectation: "Preserve cover until paid.", facts: [{ ...statement, party: "company", memory: company }] }
  const saved = await runContractTest(pool, scope, "test", { action: "save", revision: 2, definition })
  assert.equal(saved.status, "saved")
  assert.notEqual((await resolve(selected)).binding, initial.binding)
  assert.equal((await run(request, { ...dispatch, index: 1 })).status, "expired")
  const beforeCorrection = await run(request)
  const corrected = await save({ ...original, text: "Our insurance was renewed." }, company)
  assert.equal((await run(request, { approval: beforeCorrection.approval, index: 0 })).status, "stale")
  assert.equal(await lock(selected), null)
  const fresh = await lock([corrected])
  const linked = planMemoryResult(draft, { locale: "ru", revision: 2 }, fresh)
  assert.deepEqual(linked.local, { checked: 1, attention: 1 })
  assert.match(linked.answer, /устаревшие данные тестов/)
  assert(!linked.answer.includes(definition.title))
  assert.deepEqual(linked.passages.map(row => row.clause), ["payment", "services"])
  assert.equal((await manageMemory(pool, scope, { action: "forget", ref: corrected })).status, "memory")
  assert.equal(await lock([corrected]), null)
  assert.equal(await setProjectArchived(pool, scope, 1, true), "saved")
  assert.equal(await resolve([other]), null)
} finally {
  await pool.end()
}
