// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import test from "node:test"
import { chatActivity, chatQuestions } from "../../../src/server/chat-activity.ts"
import { chatRules } from "../../../src/server/chat-rules.ts"
import { chatFacts } from "../../../src/server/chat-facts.ts"
import { chatSchedules } from "../../../src/server/chat-schedules.ts"
import { chatWording } from "../../../src/server/chat-wording.ts"
import { answerDocumentConversation, openDocumentConversations, resolveConversationCitation, startDocumentConversation } from "../../../src/server/document-conversations.ts"
import { runBrowserFixture } from "../../browser/run-fixture.mjs"

test("OPS-008 disabled chat and unsupported send fields stop before opening a database connection", async t => {
  const previous = process.env.CROSSCLAUSE_LOCAL_CHAT
  t.after(() => {
    if (previous === undefined) delete process.env.CROSSCLAUSE_LOCAL_CHAT
    else process.env.CROSSCLAUSE_LOCAL_CHAT = previous
  })
  const scope = { actorId: randomUUID(), organisationId: randomUUID(), projectId: randomUUID(), contractId: randomUUID() }
  const question = { conversation: randomUUID(), id: randomUUID(), revision: 1, text: "Show the integrity checks" }
  const citation = { conversation: question.conversation, id: question.id, index: 0, quoteHead: 1 }
  const lookup = { conversation: question.conversation, scope: "project", revision: 1 }
  const pool = { connect: t.mock.fn(() => assert.fail("Unexpected database connection")) }
  const outbound = t.mock.method(globalThis, "fetch", () => assert.fail("Unexpected network request"))
  delete process.env.CROSSCLAUSE_LOCAL_CHAT
  for (const setting of [undefined, "0"]) {
    if (setting !== undefined) process.env.CROSSCLAUSE_LOCAL_CHAT = setting
    assert.deepEqual(await openDocumentConversations(pool, scope), [])
    assert.equal(await startDocumentConversation(pool, scope, randomUUID(), "Delivery"), null)
    assert.equal(await answerDocumentConversation(pool, scope, question), null)
    assert.equal(await resolveConversationCitation(pool, scope, citation), null)
    assert.equal(await chatActivity(pool, scope, lookup), null)
    assert.equal(await chatRules(pool, scope, { conversation: question.conversation, revision: 1 }), null)
    assert.equal(await chatFacts(pool, scope, { conversation: question.conversation, revision: 1 }), null)
    assert.equal(await chatSchedules(pool, scope, { conversation: question.conversation, revision: 1, agreementRevision: 1 }), null)
    assert.equal(await chatWording(pool, scope, { ...lookup, query: "five days" }), null)
    assert.equal(await chatQuestions(pool, scope, lookup, () => assert.fail("Unexpected question")), null)
  }
  process.env.CROSSCLAUSE_LOCAL_CHAT = "1"
  assert.equal(await chatRules(pool, scope, lookup), null)
  assert.equal(await chatFacts(pool, scope, lookup), null)
  assert.equal(await chatSchedules(pool, scope, { ...lookup, agreementRevision: 1 }), null)
  for (const extra of [{ text: "draft" }, { revision: 0 }, { revision: 1.1 }, { conversation: [] }, { scope: "workspace" }]) {
    assert.equal(await chatActivity(pool, scope, { ...lookup, ...extra }), null)
    assert.equal(await chatWording(pool, scope, { ...lookup, query: "five days", ...extra }), null)
    assert.equal(await chatQuestions(pool, scope, { ...lookup, ...extra }, () => assert.fail("Unexpected question")), null)
  }
  assert.equal(await resolveConversationCitation(pool, scope, { ...citation, range: {} }), null)
  assert.equal(await answerDocumentConversation(pool, scope, { ...question, provider: "external" }), null)
  assert.equal(pool.connect.mock.callCount(), 0)
  assert.equal(outbound.mock.callCount(), 0)
})

test("OPS-008 and AST-006 inspect private facts in the local picker without disclosing sources or changing the draft", () =>
  runBrowserFixture("tests/requirements/OPS-008/facts-browser.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1",
  }))

test("OPS-008 local chat rejects extra parameters without changing history and reads only the authorised revision", () =>
  runBrowserFixture("tests/requirements/OPS-008/processing-browser.mjs", {
    ...process.env, CROSSCLAUSE_LOCAL_CHAT: "1",
  }))
