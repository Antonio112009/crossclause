// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mock } from "node:test"
import { Pool } from "pg"
import { chromium } from "playwright"
import { readDraft } from "../../../src/lib/contract.ts"
import { changeContractDraftingBrief, createContract, saveContract } from "../../../src/server/contracts.ts"
import { answerDocumentConversation, openDocumentConversations } from "../../../src/server/document-conversations.ts"
import { withOrganisationRead } from "../../../src/server/organisations.ts"
import { createProject } from "../../../src/server/projects.ts"
import { enrolFirstSession } from "../../browser/first-session.mjs"

const origin = process.env.CROSSCLAUSE_URL
const password = process.env.CROSSCLAUSE_FIXTURE_PASSWORD
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const browser = await chromium.launch()

// Observe the rows delivered to the service, including reads that produce no answer.
const drafts = []
const observedPool = {
  async connect() {
    const client = await pool.connect()
    return {
      release: destroy => client.release(destroy),
      async query(...args) {
        const result = await client.query(...args)
        for (const row of result.rows) if (Object.hasOwn(row, "draft")) drafts.push(row)
        return result
      },
    }
  },
}

try {
  const owner = await browser.newPage()
  await enrolFirstSession(owner, { origin, email: "owner@example.test", password })
  await owner.getByRole("link", { name: /Browser Fixture Studio/ }).click()
  await owner.waitForURL(/\/workspace\/[a-f0-9-]+$/)
  const scope = {
    organisationId: new URL(owner.url()).pathname.split("/")[2], actorId: process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID,
    projectId: randomUUID(), contractId: randomUUID(),
  }
  const other = { ...scope, contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Local processing"))
  assert(await createContract(pool, scope, "Supply terms"))
  assert(await createContract(pool, other, "Other agreement"))
  const draft = structuredClone(readDraft(null))
  const save = async base => {
    assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base, draft })).status, "saved")
  }
  draft.clauses.services.content[0].content = [{ type: "text", text: "Delivery takes five days." }]
  await save(1)
  assert.equal((await changeContractDraftingBrief(pool, scope, {
    requestId: randomUUID(), base: 2, brief: { agreedTerms: "Private negotiating position" },
  })).status, "saved")
  draft.clauses.services.content[0].content[0].text = "Delivery takes eight days."
  await save(3)

  const endpoint = owner.url() + "/projects/" + scope.projectId + "/contracts/" + scope.contractId + "/chat"
  async function post(data, status = 200, query = "") {
    const response = await owner.request.post(endpoint + query, { data, headers: { origin }, maxRedirects: 0 })
    assert.equal(response.status(), status, data.action + query + " with " + Object.keys(data).join(", "))
    if (status === 200) return response.json()
    assert.equal(await response.text(), "")
  }
  async function rejectExtras(data, extra) {
    await post({ ...data, ...extra }, 400)
    await post(data, 400, "?provider=external")
    await post(data, 400, "?source=test")
  }
  const open = { action: "open" }
  await rejectExtras(open, { provider: "external" })
  const sessions = await withOrganisationRead(pool, scope, client => client.query(
    "SELECT conversation_id FROM crossclause.document_conversation WHERE contract_id = $1", [scope.contractId]))
  assert.equal(sessions.rowCount, 0)
  const initial = await post(open)
  const start = { action: "start", name: "Delivery", id: randomUUID() }
  await rejectExtras(start, { endpoint: "https://unapproved.example.test" })
  assert.deepEqual(await post(open), initial)
  const session = await post(start)
  const question = { conversation: session.id, id: randomUUID(), revision: 3, clause: "services", text: "Show this clause" }
  const send = { action: "send", ...question }
  await rejectExtras(send, { provider: "external" })
  await post({ ...send, endpoint: "https://unapproved.example.test" }, 400)
  await post({ ...send, name: "Unexpected field for a question" }, 400)
  await post({ ...send, quoteHead: 3 }, 404)
  await post({ ...send, quoteHead: 2 }, 400)
  await post({ ...send, clause: undefined, quoteHead: 4 }, 400)
  const quotes = [{ clause: "services", from: 1, to: 9 }]
  const quoted = { ...send, clause: undefined, quotes, quoteHead: 4 }
  await post({ ...send, quotes, quoteHead: 4 }, 400)
  await post({ ...quoted, quotes: [{ ...quotes[0], text: "untrusted" }] }, 400)
  await post({ ...quoted, quoteHead: 3 }, 404)
  await post({ ...quoted, provider: "external" }, 400)
  const before = [...initial, session]
  assert.deepEqual(await post(open), before)

  const outbound = mock.method(globalThis, "fetch", () => assert.fail("Unexpected network request"))
  try {
    const [foreign] = await openDocumentConversations(pool, other)
    const answer = input => answerDocumentConversation(observedPool, scope, input)
    assert.equal(await answer({ ...question, conversation: foreign.id, revision: 1 }), null)
    assert.equal(await answer({ ...question, clause: undefined, conversation: foreign.id, quotes, quoteHead: 4 }), null)
    assert.equal(await answer({ ...question, revision: 5 }), null)
    assert.deepEqual(drafts, [])
    assert.deepEqual(await openDocumentConversations(pool, scope), before)
    const reply = await answer(question)
    assert.equal(drafts.length, 1)
    assert.deepEqual(Object.keys(drafts[0]), ["draft"])
    assert.match(reply.messages[1].text, /Delivery takes five days/)
    assert.doesNotMatch(JSON.stringify(reply), /Private negotiating position|Delivery takes eight days/)
    assert.deepEqual(await answer(question), reply)
    assert.deepEqual(await openDocumentConversations(pool, other), [foreign])
    assert.equal(outbound.mock.callCount(), 0)
  } finally {
    outbound.mock.restore()
  }
  const retried = await post({ ...send, quoteHead: 4 })
  assert.deepEqual(await post(send), retried)
  assert.equal(retried.messages.length, 2)
  const citation = { action: "citation", id: question.id, conversation: session.id, index: 0, quoteHead: 4 }
  assert.deepEqual(await post(citation), {
    kind: "clause", revision: 3, clause: "services", heading: "Scope of services", number: "2", total: 6,
  })
  await rejectExtras(citation, { provider: "external" })
  for (const extra of [{ clause: "payment" }, { revision: 2 }, { text: "Untrusted" }, { quotes }, { index: -1 },
    { index: 0.5 }, { index: 2 ** 31 }, { quoteHead: 0 }, { conversation: "invalid" }]) {
    await post({ ...citation, ...extra }, 400)
  }
  for (const mismatch of [{ index: 1 }, { quoteHead: 3 }, { id: randomUUID() }, { conversation: initial[0].id }]) {
    await post({ ...citation, ...mismatch }, 404)
  }
  assert.deepEqual(await post(open), [...initial, retried])
} finally {
  await Promise.all([browser.close(), pool.end()])
}
