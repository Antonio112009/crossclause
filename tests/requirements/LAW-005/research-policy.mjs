// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mock } from "node:test"
import { Pool } from "pg"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { changeContractGoverningLaw, changeContractReviewDates, createContract, saveContract } from "../../../src/server/contracts.ts"
import { openDocumentConversations } from "../../../src/server/document-conversations.ts"
import { modelFor } from "../../../src/lib/model-chat.ts"
import { runChatReviewPlan } from "../../../src/server/chat-review-plan.ts"
import { runModelQuestion } from "../../../src/server/model-chat.ts"
import { listOrganisations } from "../../../src/server/organisations.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"
import { assessment, feed, sectionUrl, statute, summary } from "./research-fixture.mjs"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const law = code => ({ code, customName: null })
const secret = "synthetic-confirmation-key"
let badSource = false
let invalid = true
let searches = 0
let charges = 0
const transport = mock.method(globalThis, "fetch", async (url, options) => {
  if (url === "https://api.openai.com/v1/responses") {
    charges++
    const { model } = JSON.parse(options.body)
    const text = JSON.stringify({ summary, sources: [invalid ? "S99" : "S1"], edits: [] })
    return Response.json({ model, status: "completed", usage: { input_tokens: 250, output_tokens: 220 },
      output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text }] }] })
  }
  searches++
  const xml = body => new Response(body, { headers: { "content-type": "application/xml" } })
  if (url === sectionUrl(3) + "/data.xml") return xml(badSource ? "<unknown/>" : statute(3))
  if (url === sectionUrl(11) + "/data.xml") return xml(statute(11))
  if (url.startsWith("https://caselaw.nationalarchives.gov.uk/atom.xml?")) return xml(feed)
  assert.fail("unapproved destination")
})

try {
  const [org] = await listOrganisations(pool, actorId)
  const scope = { actorId, organisationId: org.id, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, scope, scope.projectId, "Test research"))
  assert(await createContract(pool, scope, "Test terms", undefined, law("SC")))
  const grant = { enabled: true, provider: "openai", purposes: ["drafting"], projectIds: [scope.projectId],
    fields: ["question", "clause", "history", "document"], maxBytes: 16384, retentionDays: 30, monthlyPence: 1000, runPence: 500 }
  const limited = { ...grant, fields: ["question", "clause", "history"] }
  assert(await saveAiPolicy(pool, scope, 0, limited))
  const draft = { order: ["services"], clauses: { services: { type: "doc",
    content: [{ type: "paragraph", content: [{ type: "text", text: "Liability for delay." }] }] } } }
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).status, "saved")
  const [chat] = await openDocumentConversations(pool, scope)
  const input = { agent: true, research: "liability", purpose: "drafting", field: "clause", clause: "services",
    conversation: chat.id, revision: 2, question: "Can we change this?" }
  const ask = (question = input, plan) =>
    runModelQuestion(pool, scope, secret, question, plan?.approval, plan?.research)
  const dates = async (execution, asOf = assessment) => {
    const result = await changeContractReviewDates(pool, scope, { requestId: randomUUID(), base: input.revision,
      dates: { execution, assessment: asOf } })
    assert.equal(result.status, "saved")
    input.revision++
  }
  await dates("2025-07-01")
  assert.equal((await ask()).status, "denied")
  assert(await saveAiPolicy(pool, scope, 1, grant))
  assert.equal((await ask()).status, "researchScope")
  assert.equal((await changeContractGoverningLaw(pool, scope, {
    requestId: randomUUID(), base: input.revision, law: law("EW"),
  })).status, "saved")
  input.revision++
  await dates(null)
  assert.equal((await ask()).status, "researchScope")
  await dates("2025-07-01", "2099-01-01")
  assert.equal((await ask()).status, "researchScope")
  await dates("2025-07-01")
  const batch = { conversation: chat.id, revision: input.revision, goal: input.question,
    role: "supplier", profile: "difficult", locale: "en-GB", steps: ["integrity", "research"],
    research: { topic: "liability", clause: input.clause, route: modelFor("drafting"), depth: "auto" } }
  const run = dispatch => runChatReviewPlan(pool, scope, secret, batch, dispatch)
  assert(await saveAiPolicy(pool, scope, 2, limited))
  assert.equal((await ask()).status, "denied")
  assert.equal((await run()).status, "denied")
  assert.equal(searches, 0)
  assert.equal(charges, 0)
  assert(await saveAiPolicy(pool, scope, 3, grant))
  for (const flag of ["CROSSCLAUSE_LEGAL_RESEARCH", "CROSSCLAUSE_ONLINE_RESEARCH", "CROSSCLAUSE_LOCAL_CHAT"]) {
    process.env[flag] = "0"
    assert.equal((await ask()).status, "denied")
    process.env[flag] = "1"
  }
  for (const forged of [{ agent: false }, { research: "__proto__" }, { field: "document", clause: undefined },
    { conversation: randomUUID() }, { includeHistory: true }, { revision: 3 }, { research: "https://example.org" }]) {
    assert.equal((await ask({ ...input, ...forged })).status, "denied")
  }
  assert.equal(searches, 0)
  badSource = true
  assert.equal((await ask()).status, "researchUnavailable")
  badSource = false
  const plan = await ask()
  assert.equal(plan.status, "preview")
  assert.equal(plan.wholeSelection, true)
  const changed = structuredClone(plan)
  changed.research.cases[0].url = "https://example.org"
  assert.equal((await ask(input, changed)).status, "expired")
  assert.equal((await ask(input, { approval: plan.approval })).status, "expired")
  assert.equal((await ask({ ...input, question: "changed" }, plan)).status, "expired")
  assert.equal(searches, 6)
  assert.equal(charges, 0)
  assert.equal((await ask(input, plan)).status, "invalidResearch")
  assert.equal((await ask(input, plan)).status, "duplicate")
  assert.equal(charges, 1)
  assert.equal((await openDocumentConversations(pool, scope))[0].messages.length, 0)
  const spent = await readAiPolicy(pool, scope)
  assert(spent.spentPence > 0 && spent.reservedPence === 0)
  invalid = false
  const retry = await ask()
  const response = await ask(input, retry)
  assert.equal(response.status, "answered")
  const reply = response.conversation.messages.at(-1)
  assert.deepEqual(reply.edits, [])
  assert.equal(reply.usage.wholeSelection, true)
  assert.deepEqual(reply.usage.fields, ["question", "clause", "document"])
  assert.deepEqual(reply.research, { ...retry.research, sources: ["S1"] })
  assert.equal((await ask({ ...input, research: undefined, includeHistory: true })).status, "denied")
  const plain = await ask({ ...input, research: undefined, agent: false, field: "question", clause: undefined, includeHistory: true })
  assert.equal(plain.status, "preview")
  assert.equal(plain.historyCount, 0)
  assert(!plain.input.includes(summary))
  // A multi-step preview is the only public lookup. Every dispatch must reproduce the signed evidence.
  const quote = await run()
  assert.equal(quote.status, "preview")
  assert.equal(quote.quotes[1].call.wholeSelection, true)
  assert.equal(quote.maxPence, quote.quotes[1].maxPence)
  const { snapshot } = quote.quotes[1]
  const first = { index: 0, approval: quote.approval, snapshot }
  const edited = structuredClone(first)
  edited.snapshot.statutes[0].text = "Different wording"
  assert.equal((await run(edited)).status, "expired")
  assert.equal((await run({ ...first, snapshot: undefined })).status, "invalid")
  assert.equal((await run(first)).status, "completed")
  const second = { ...first, index: 1 }
  process.env.CROSSCLAUSE_LEGAL_RESEARCH = "0"
  assert.equal((await run(second)).status, "denied")
  process.env.CROSSCLAUSE_LEGAL_RESEARCH = "1"
  assert.equal(charges, 2)
  const done = await run(second)
  assert.equal(done.status, "completed")
  assert.equal(done.conversation.messages.at(-1).plan.stepIndex, 1)
  assert.deepEqual(done.conversation.messages.at(-1).research, { ...snapshot, sources: ["S1"] })
  assert.equal((await run(second)).status, "duplicate")
  assert.equal(searches, 12)
  assert.equal(charges, 3)

  const stale = await ask()
  assert(await saveAiPolicy(pool, scope, 4, limited))
  assert.equal((await ask(input, stale)).status, "denied")
  assert.equal((await ask()).status, "denied")
  assert(await saveAiPolicy(pool, scope, 5, grant))
  assert.equal((await ask(input, stale)).status, "expired")
  assert.equal(await setProjectArchived(pool, scope, 1, true), "saved")
  assert.equal((await ask()).status, "denied")
  assert.equal(searches, 15)
  assert.equal(charges, 3)
} finally {
  transport.mock.restore()
  await pool.end()
}
