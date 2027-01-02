// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { createContract, saveContract, saveContractInTransaction } from "../../../src/server/contracts.ts"
import { answerDocumentConversation, openDocumentConversations } from "../../../src/server/document-conversations.ts"
import { listOrganisations, withOrganisationWrite } from "../../../src/server/organisations.ts"
import { createProject } from "../../../src/server/projects.ts"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
try {
  const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
  const [org] = await listOrganisations(pool, actorId)
  const scope = { actorId, organisationId: org.id, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Quoted terms"))
  assert(await createContract(pool, scope, "Printing agreement"))
  const paragraph = text => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] })
  const revision = (base, services) => ({
    base, requestId: randomUUID(), draft: { order: ["services", "payment"], clauses: {
      services: paragraph(services), payment: paragraph("ten days after delivery. Confidential."),
    } },
  })
  assert.equal((await saveContract(pool, scope, revision(1, "five days, five days. Private."))).status, "saved")
  const reopen = async () => (await openDocumentConversations(pool, scope))[0]
  const conversation = (await reopen()).id
  const first = { clause: "services", from: 1, to: 10 }
  const later = { clause: "services", from: 12, to: 21 }
  const fee = { clause: "payment", from: 1, to: 9 }
  const input = { id: randomUUID(), conversation, quotes: [first, later], quoteHead: 2, revision: 2, text: "Compare these quotes" }
  const ask = (overrides = {}) => answerDocumentConversation(pool, scope, { ...input, ...overrides })
  const [initial, retry] = await Promise.all([ask(), ask()])
  assert(initial)
  assert.deepEqual(initial, retry)
  assert.equal(initial.messages.length, 2)
  const answer = initial.messages.at(-1)
  assert.match(answer.text, /identical/)
  assert.doesNotMatch(answer.text, /Private|Confidential/)
  assert.deepEqual(answer.passages.map(({ clause, range }) => ({ clause, ...range })), [first, later])
  for (const overrides of [
    { quotes: [later, first] }, { quotes: [first] }, { quotes: [first, fee] },
    { quotes: undefined, quoteHead: undefined },
  ]) assert.equal(await ask(overrides), null)
  for (const overrides of [
    { quotes: [] }, { quotes: [first, first] }, { quotes: [first, { ...fee, to: 999 }] },
    { quotes: [first, { ...fee, text: "extra" }] }, { clause: "services" },
    { quotes: [{ ...fee, clause: "unknown" }] }, { quoteHead: undefined }, { quoteHead: 3 },
    { quotes: undefined }, { quoteHead: "2" }, { quoteHead: 1 },
  ]) assert.equal(await ask({ id: randomUUID(), ...overrides }), null)
  assert.deepEqual(await reopen(), initial)

  const mismatched = { id: randomUUID(), text: "Compare clauses 1 and 2" }
  const problem = await ask(mismatched)
  const clarification = problem.messages.at(-1)
  assert.match(clarification.text, /clause numbers/)
  assert.doesNotMatch(clarification.text, /identical|five days|ten days|Private|Confidential/)
  assert.deepEqual(clarification.passages, answer.passages)
  assert.deepEqual(await ask(mismatched), problem)
  assert.equal(await ask({ ...mismatched, quotes: [first, fee] }), null)
  for (const text of ["Compare clauses: 1 and 2", "Сравни пункты: 1 и 2"]) {
    const reply = (await ask({ id: randomUUID(), text })).messages.at(-1)
    assert.match(reply.text, /clause numbers|номера пунктов/)
    assert.deepEqual(reply.passages, answer.passages)
  }
  const correct = (await ask({ id: randomUUID(), quotes: [first, fee], text: "Compare §2 with clause 1" })).messages.at(-1)
  assert.match(correct.text, /attached quotes/)
  assert.match(correct.text, /five.*→.*ten/)
  assert.doesNotMatch(correct.text, /Private|Confidential/)
  assert.deepEqual(correct.passages.map(p => p.clause), ["services", "payment"])

  const plain = { id: randomUUID(), quotes: undefined, quoteHead: undefined, text: "Show clause 2" }
  const ordinary = await ask(plain)
  assert.match(ordinary.messages.at(-1).text, /Confidential/)
  assert.equal(await ask({ id: plain.id, text: plain.text }), null)
  const limited = await ask({ id: randomUUID(), text: plain.text })
  assert.match(limited.messages.at(-1).text, /clause numbers/)
  assert.doesNotMatch(limited.messages.at(-1).text, /Confidential/)
  assert.equal(limited.messages.at(-1).passages.length, 2)

  // A save has updated the head but has not yet committed. The chat request
  // must observe that save before it can record a turn for the earlier head.
  let duringSave
  await withOrganisationWrite(pool, scope, async client => {
    assert.equal((await saveContractInTransaction(client, scope, revision(2, "ж".repeat(4000)))).status, "saved")
    let finished = false
    duringSave = ask({ id: randomUUID() }).finally(() => { finished = true })
    for (let i = 0; i < 100 && !finished; i++) {
      const blocked = await client.query("SELECT 1 FROM pg_locks WHERE NOT granted AND pg_backend_pid() = ANY(pg_blocking_pids(pid))")
      if (blocked.rowCount) return
      await new Promise(resolve => setTimeout(resolve, 10))
    }
  })
  assert.equal(await duringSave, null, "stale quote request following a concurrent save")
  assert.deepEqual(await reopen(), limited)
  assert.equal(await ask({ id: randomUUID() }), null)
  const original = await ask({ id: randomUUID(), quotes: [first, fee], quoteHead: 3, text: "Сравни формулировки из пунктов № 2 и 1" })
  assert.match(original.messages.at(-1).text, /five.*→.*ten/)
  assert.deepEqual(original.messages.at(-1).passages.map(item => item.revision), [2, 2])
  const quotes = Array.from({ length: 8 }, (_, i) => ({ clause: "services", from: 1 + i * 500, to: 501 + i * 500 }))
  const full = await ask({ id: randomUUID(), quotes, revision: 3, quoteHead: 3, text: "Покажи цитаты" })
  assert.match(full.messages.at(-1).text, /сокращен/iu)
  assert.equal(full.messages.at(-1).passages.length, 8)
  assert.deepEqual(await reopen(), full)
  for (const [text, limit] of [["Do these have the same legal effect?", /legal effect/i], ["Сравни и проверь законность", /юридич/i]]) {
    const advice = await ask({ id: randomUUID(), quotes: [first, fee], quoteHead: 3, text })
    assert.match(advice.messages.at(-1).text, limit)
  }
} finally {
  await pool.end()
}
