// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { readFileSync } from "node:fs"
import { Pool } from "pg"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { runChatReviewPlan } from "../../../src/server/chat-review-plan.ts"
import { createContract, saveContract } from "../../../src/server/contracts.ts"
import { openDocumentConversations, startDocumentConversation } from "../../../src/server/document-conversations.ts"
import { listOrganisations, withOrganisationRead } from "../../../src/server/organisations.ts"
import { createProject } from "../../../src/server/projects.ts"

// Run the same synthetic provider used by the chat panel in this server process.
assert(process.env.CROSSCLAUSE_FIXTURE_SERVER_LOG && process.env.CROSSCLAUSE_URL)
process.env.CROSSCLAUSE_ORIGIN = process.env.CROSSCLAUSE_URL
const { agreement, goal, journal, summaries } = await import("./review-plan-fixture.mjs")
const calls = () => readFileSync(journal, "utf8").trim().split("\n").map(line => JSON.parse(line))
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
try {
  const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const scope = { actorId, organisationId, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Private reviews"))
  assert(await createContract(pool, scope, "Payment terms"))
  const order = agreement.map(() => "clause-" + randomUUID())
  const save = (base, days) => saveContract(pool, scope, {
    requestId: randomUUID(), base, draft: { order, clauses: Object.fromEntries(agreement.map(({ heading, text }, i) =>
      [order[i], { type: "doc", attrs: { title: heading }, content: [
        { type: "paragraph", content: [{ type: "text", text: text.replace("14 days", days + " days") }] },
      ] }])) },
  })
  assert.equal((await save(1, 14)).status, "saved")
  const [{ id: conversation }] = await openDocumentConversations(pool, scope)
  const other = randomUUID()
  assert(await startDocumentConversation(pool, scope, other, "Separate review"))
  const grant = { enabled: true, provider: "openai", purposes: ["review", "drafting"], projectIds: [scope.projectId],
    fields: ["question", "document", "history"], maxBytes: 16_384, retentionDays: 30, monthlyPence: 1000, runPence: 500 }
  assert(await saveAiPolicy(pool, scope, 0, grant))
  const run = (plan, dispatch) => runChatReviewPlan(pool, scope, "synthetic-adaptive-secret", plan, dispatch)
  const send = (plan, quote, index = 0) => run(plan, { approval: quote.approval, index })
  const root = { conversation, revision: 2, goal, role: "supplier", profile: "difficult", locale: "en-GB",
    steps: ["review", "scenarios"] }
  const original = await run(root)
  assert.equal(original.status, "preview")
  const first = await send(root, original)
  assert.equal(first.status, "completed")
  assert.equal(first.conversation.messages.at(-1).review.findings[0].severity, "high")
  assert(first.pence > 0 && first.pence < original.maxPence)
  const after = first.conversation.messages.at(-2).id
  const revised = { ...root, after, steps: ["attack", "scenarios"] }
  assert.equal((await run({ ...revised, after: randomUUID() })).status, "stale")
  assert.equal((await run({ ...revised, conversation: other })).status, "stale")
  for (const changes of [{ steps: ["review"] }, { priorPence: 0 }, { role: "client" }, { after: "" }]) {
    assert.equal((await run({ ...revised, ...changes })).status, "invalid")
  }
  const next = await run(revised)
  assert.equal(next.status, "preview")
  assert.equal(next.priorPence, first.pence)
  assert.deepEqual(next.quotes.map(step => step.kind), revised.steps)
  assert(next.maxPence > 0)
  assert.equal(next.maxPence, next.quotes[0].maxPence)
  assert(!next.quotes[0].call.input.includes(summaries.review))
  const alternative = await run({ ...revised, steps: ["integrity"] })
  assert.equal(alternative.status, "preview")
  assert.equal((await send(revised, original)).status, "stale")
  assert.equal((await send({ ...root, steps: revised.steps }, next)).status, "expired")
  assert.equal((await send({ ...revised, goal: "Review everything" }, next)).status, "expired")
  assert.equal((await send(revised, next, 1)).status, "order")
  assert.equal(calls().length, 1)

  // A proposal alone does not change the thread. The first saved continuation
  // retires both the old unexecuted remainder and competing previews.
  const attack = await send(revised, next)
  assert.equal(attack.status, "completed")
  assert(attack.pence > 0 && attack.pence <= next.maxPence)
  assert.equal(attack.conversation.messages.at(-1).plan.after, after)
  assert.equal((await send(root, original, 1)).status, "duplicate")
  assert.equal((await send({ ...revised, steps: ["integrity"] }, alternative)).status, "stale")
  assert.equal((await send(revised, next)).status, "duplicate")
  const carried = await send(revised, next, 1)
  assert.equal(carried.status, "completed")
  assert.equal(carried.pence, 0)
  assert.equal(calls().length, 2)
  assert.equal(calls()[1].input, next.quotes[0].call.input)
  const settled = first.pence + attack.pence
  const usage = await readAiPolicy(pool, scope)
  assert.equal(usage.spentPence, settled)
  assert.equal(usage.reservedPence, 0)
  const reopened = (await openDocumentConversations(pool, scope)).find(thread => thread.id === conversation)
  assert.deepEqual(reopened.messages.filter(m => m.plan).map(m => m.plan.steps[m.plan.stepIndex]),
    ["review", "attack", "scenarios"])
  const last = { ...root, after: reopened.messages.at(-2).id, steps: ["integrity"] }
  assert.equal((await run({ ...last, steps: ["review"] })).status, "invalid")
  assert.equal((await run({ ...last, after: attack.conversation.messages.at(-2).id })).status, "stale")
  const free = await run(last)
  assert.equal(free.status, "preview")
  assert.equal(free.priorPence, settled)
  assert.equal(free.maxPence, 0)

  // The second thread's cap covers the new call by itself, but cannot
  // cover both the settled review and this new maximum.
  const separate = { ...root, conversation: other }
  const check = await send(separate, await run(separate))
  assert.equal(check.status, "completed")
  const follow = { ...revised, conversation: other, after: check.conversation.messages.at(-2).id }
  const priced = await run(follow)
  assert.equal(priced.status, "preview")
  assert.equal(priced.priorPence, check.pence)
  assert(await saveAiPolicy(pool, scope, 1, { ...grant, runPence: priced.maxPence }))
  assert.equal((await run({ ...separate, steps: follow.steps })).status, "preview")
  assert.equal((await run(follow)).status, "budget")
  assert.equal((await send(follow, priced)).status, "budget")
  assert.equal((await save(2, 21)).status, "saved")
  assert.equal((await send(last, free)).status, "stale")
  assert.equal((await run({ ...last, revision: 3 })).status, "stale")
  assert.equal(calls().length, 3)
  assert.equal((await readAiPolicy(pool, scope)).spentPence, settled + check.pence)

  // Claims follow the private conversation through to project deletion.
  const claims = actorId => withOrganisationRead(pool, { ...scope, actorId }, async client =>
    (await client.query("SELECT FROM crossclause.review_continuation WHERE project_id = $1", [scope.projectId])).rowCount)
  assert.equal(await claims(actorId), 2)
  assert.equal(await claims(randomUUID()), 0)
  const fixture = new URL(process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL)
  assert.equal(fixture.hostname, "127.0.0.1")
  assert.equal(fixture.username, "crossclause_app")
  fixture.username = "postgres"
  fixture.password = "crossclause-synthetic-tests"
  const admin = new Pool({ connectionString: fixture.href })
  try {
    const removed = await admin.query(`SELECT crossclause.purge_project_data(organisation_id, project_id, created_at) AS done
      FROM crossclause.project WHERE organisation_id = $1 AND project_id = $2`, [organisationId, scope.projectId])
    assert.equal(removed.rows[0].done, true)
    assert.equal((await admin.query("SELECT FROM crossclause.review_continuation")).rowCount, 0)
    assert.equal((await admin.query("SELECT FROM crossclause.document_conversation_turn")).rowCount, 0)
    assert.equal((await admin.query("SELECT FROM crossclause.ai_budget_reservation WHERE actual_pence IS NOT NULL")).rowCount, 3)
  } finally {
    await admin.end()
  }
} finally {
  await pool.end()
}
