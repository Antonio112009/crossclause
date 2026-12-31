// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { disabledAiPolicy } from "../../../src/lib/ai-policy.ts"
import { taskSnapshot } from "../../../src/lib/task-centre.ts"
import { reserveAiRun, saveAiPolicy, settleAiRun } from "../../../src/server/ai-policy.ts"
import { readAiUsage } from "../../../src/server/ai-usage.ts"
import { runChatReviewPlan } from "../../../src/server/chat-review-plan.ts"
import { createContract } from "../../../src/server/contracts.ts"
import { recordModelTurn, startDocumentConversation } from "../../../src/server/document-conversations.ts"
import { listOrganisations, withOrganisationRead } from "../../../src/server/organisations.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { issueProjectInvitation, registerProjectInvitee } from "../../../src/server/project-invitations.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"
import { readTaskCentre } from "../../../src/server/task-centre.ts"

const fixture = new URL(process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL)
assert.equal(fixture.hostname, "127.0.0.1")
assert.equal(fixture.username, "crossclause_app")
const pool = new Pool({ connectionString: fixture.href })
// The disposable fixture operator can simulate reuse of a removed contract ID.
fixture.username = "postgres"
fixture.password = "crossclause-synthetic-tests"
const admin = new Pool({ connectionString: fixture.href })
const centre = scope => readTaskCentre(pool, scope)
const receipts = scope => withOrganisationRead(pool, scope, async client =>
  (await client.query("SELECT request_id FROM crossclause.my_contract_calls()")).rows.map(row => row.request_id))

try {
  const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const owner = { actorId, organisationId, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, owner, owner.projectId, "Shipping"))
  assert(await createContract(pool, owner, "Freight"))
  const email = "task-editor@example.test"
  const invite = await issueProjectInvitation(pool, randomUUID(), owner, { id: randomUUID(), email, role: "editor" })
  assert(await registerProjectInvitee(pool, invite.token, {
    name: "Editor", email, password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD,
  }))
  const member = (await listProjectAccess(pool, owner)).find(person => person.email === email)
  const editor = { ...owner, actorId: member.id }
  assert.equal(await centre({ ...editor, organisationId: randomUUID() }), null)
  assert.equal(await centre({ ...owner, actorId: randomUUID() }), null)
  assert.deepEqual(await centre(editor), { calls: [], turns: [] })
  assert(await saveAiPolicy(pool, owner, 0, {
    ...disabledAiPolicy(), enabled: true, provider: "openai", purposes: ["chat"], projectIds: [owner.projectId],
    fields: ["question"], retentionDays: 30, monthlyPence: 500, runPence: 40,
  }))
  const model = "gpt-6.2-sol"
  const tokens = { model, inputTokens: 28, outputTokens: 11, cachedTokens: 0 }
  async function reserve(scope) {
    const id = randomUUID()
    assert.equal(await reserveAiRun(pool, scope, {
      id, version: 1, provider: "openai", purpose: "chat", fields: ["question"], bytes: 500,
      retentionDays: 30, maxPence: 40, details: { contractId: scope.contractId, model, pencePerDollar: 83 },
    }), "reserved")
    return id
  }
  const conversation = randomUUID()
  // The same session ID in the same document still belongs to separate authors.
  for (const [scope, name] of [[owner, "Owner only"], [editor, "My deadlines"]]) {
    assert(await startDocumentConversation(pool, scope, conversation, name))
    const id = await reserve(scope)
    assert(await settleAiRun(pool, scope, id, 3, tokens))
    assert(await recordModelTurn(pool, scope, {
      conversation, question: name, purpose: "chat", revision: 1, field: "question",
    }, {
      id, version: 1, text: name + " answer", passages: [],
      usage: { ...tokens, route: model, provider: "OpenAI", depth: "auto", purpose: "chat", field: "question",
        fields: ["question"], historyCount: 0, pence: 3 },
    }))
  }
  const request = { conversation, revision: 1, locale: "en-GB", role: "client", profile: "negotiator",
    goal: "Check all clauses", steps: ["integrity", "scenarios"] }
  const run = dispatch => runChatReviewPlan(pool, editor, "fixture-plan", request, dispatch)
  const quote = await run()
  assert.equal(quote.status, "preview")
  assert.equal((await run({ approval: quote.approval, index: 0 })).status, "completed")
  const pending = await reserve(editor)
  const own = await centre(owner)
  assert.deepEqual(own.turns.map(turn => turn.question), ["Owner only"])
  assert.deepEqual(await receipts(owner), [own.turns[0].id])
  const before = await centre(editor)
  assert.deepEqual(before.turns.map(turn => turn.question), ["My deadlines", request.goal])
  assert.deepEqual(before.calls.map(call => call.id), [before.turns[0].id, pending])
  assert.equal(before.calls[1].pence, null)
  assert.equal(before.turns[1].plan.stepIndex, 0)
  const summary = taskSnapshot(before)
  assert.deepEqual([summary.pence, summary.held], [3, 40])
  assert.deepEqual(summary.tasks.map(task => task.status), ["reserved", "unfinished", "completed"])
  assert.equal(await readAiUsage(pool, editor), null)
  assert.deepEqual(await withOrganisationRead(pool, editor, async client =>
    (await client.query("SELECT request_id FROM crossclause.ai_budget_reservation")).rows), [])

  // A settled charge without a response does not complete a check.
  assert(await settleAiRun(pool, editor, pending, 5, tokens))
  const updated = taskSnapshot(await centre(editor))
  assert.deepEqual([updated.pence, updated.held], [8, 0])
  assert.equal(updated.tasks.find(task => task.status === "receipt").pence, 5)
  assert.equal(await setProjectArchived(pool, owner, 1, true), "saved")
  assert.deepEqual(await centre(editor), { calls: [], turns: [] })
  assert.deepEqual(await receipts(owner), [])
  assert.equal(await setProjectArchived(pool, owner, 2, false), "saved")
  assert.deepEqual(await centre(owner), own)
  assert(await revokeProjectAccess(pool, owner, editor.actorId, member.grantVersion))
  assert.deepEqual(await centre(editor), { calls: [], turns: [] })
  assert.deepEqual(await receipts(editor), [])
  assert(await saveAiPolicy(pool, owner, 1, disabledAiPolicy()))
  assert.deepEqual(await centre(owner), own)
  process.env.CROSSCLAUSE_LOCAL_CHAT = "0"
  assert.equal(await centre(owner), null)
  process.env.CROSSCLAUSE_LOCAL_CHAT = "1"

  // A retained receipt must match the full creation timestamp, not just a UUID.
  await admin.query(`UPDATE crossclause.ai_budget_reservation SET contract_created_at = contract_created_at - interval '1 microsecond'
    WHERE organisation_id = $1 AND request_id = $2`, [organisationId, own.turns[0].id])
  assert.deepEqual(await receipts(owner), [])
  assert.deepEqual((await centre(owner)).calls, [])
} finally {
  await Promise.all([pool.end(), admin.end()])
}
