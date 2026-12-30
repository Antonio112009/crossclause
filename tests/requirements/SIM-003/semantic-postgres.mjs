// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mock } from "node:test"
import { Pool } from "pg"
import { scenarioVersion } from "../../../src/lib/scenarios.ts"
import { saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { readAiUsage } from "../../../src/server/ai-usage.ts"
import { manageCompanyExperience } from "../../../src/server/company-experience.ts"
import { createClauseNote } from "../../../src/server/contract-notes.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { answerDocumentConversation, openDocumentConversations } from "../../../src/server/document-conversations.ts"
import { createOrganisation, listOrganisations } from "../../../src/server/organisations.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { issueProjectInvitation, registerProjectInvitee } from "../../../src/server/project-invitations.ts"
import { createProject } from "../../../src/server/projects.ts"
import { modelChatOptions } from "../../../src/server/model-chat.ts"
import { runSemanticReview } from "../../../src/server/semantic-review.ts"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const starter = { kind: "starter", id: "silence", version: scenarioVersion, answer: "unknown" }
const request = { revision: 2, route: "gpt-6.3-astra", depth: "high", role: "supplier", locale: "en-GB", target: starter }
const company = { ...request, target: { kind: "company", id: randomUUID(), version: 1 } }
const custom = {
  title: "Acceptance at a regulated site",
  event: "A customer does not respond when regulated work is delivered.",
  risk: "The supplier may be unable to invoice.",
  wording: "A silent customer shall issue a signed waiver.",
  triggers: ["silent customer"],
  criteria: [{ question: "Can the supplier invoice without a reply?", phrases: ["signed waiver"] }],
}
const activation = { action: "activate", id: company.target.id, version: 0, reviewed: true,
  spec: { topic: "custom", scope: "all", safeguards: ["first"], custom } }
const evidence = [
  { clause: "1", quote: "The work is approved after five days without objections.", effect: "Inaction normally suffices." },
  { clause: "2", quote: "Invoices may be issued on approval.", effect: "Approval triggers billing." },
  { clause: "3", quote: "Regulated sites require express consent.", effect: "This exception could block approval." },
]
const order = ["acceptance", "payment", "services"]
const clauses = Object.fromEntries(order.map((id, i) => [id, { type: "doc", content: [
  { type: "paragraph", content: [{ type: "text", text: evidence[i].quote }] },
] }]))
clauses.services.content[0].content.push({ type: "text", text: " This overrides " },
  { type: "reference", attrs: { target: "acceptance", relationship: "exception" } })
const finding = { criterion: 1, coverage: "partial", explanation: "Silence can trigger billing only outside regulated sites.",
  risk: "The supplier could wait indefinitely for consent.", question: "Is the site regulated?", evidence }
const answer = { summary: "The billing trigger has an exception.", findings: [finding] }
const calls = []
let reply = answer
let duringCall
const transport = mock.method(globalThis, "fetch", async (url, options) => {
  calls.push(new Request(url, options))
  if (duringCall) await duringCall()
  if (!reply) throw Error("Simulated delivery failure")
  return Response.json({ model: request.route, status: "completed", usage: { input_tokens: 100, output_tokens: 100 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify(reply) }] }] })
})

try {
  const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const owner = { actorId, organisationId, projectId: randomUUID(), contractId: randomUUID() }
  const other = { ...owner, organisationId: randomUUID() }
  assert(await createOrganisation(pool, other, "Other organisation"))
  const save = async (scope, base) => {
    const draft = structuredClone({ order, clauses })
    if (base > 1) draft.clauses.payment.content[0].content[0].text = "The invoice is due on delivery."
    assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base, draft })).revision, base + 1)
  }
  // Reuse the same project and contract identifiers to exercise the organisation boundary.
  for (const scope of [owner, other]) {
    assert(await createProject(pool, scope, scope.projectId, "Internal project name"))
    assert(await createContract(pool, scope, "Internal document title"))
    await save(scope, 1)
  }
  const email = "semantic-editor@example.test"
  const invite = await issueProjectInvitation(pool, randomUUID(), owner, { id: randomUUID(), email, role: "editor" })
  assert(await registerProjectInvitee(pool, invite.token, { email, name: "Editor", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD }))
  const member = (await listProjectAccess(pool, owner)).find(item => item.email === email)
  const editor = { ...owner, actorId: member.id }
  const [session] = await openDocumentConversations(pool, editor)
  const history = "Private negotiation strategy"
  const note = "Internal client reminder"
  assert(await answerDocumentConversation(pool, editor, { id: randomUUID(), conversation: session.id, revision: 2, text: history }))
  assert(await createClauseNote(pool, editor, { id: randomUUID(), revision: 2, clause: order[0], reason: "note", body: note }))

  const run = (input = request, approval, scope = editor) => runSemanticReview(pool, scope, "synthetic-secret", input, approval)
  const preview = async (input = request) => {
    const plan = await run(input)
    assert.equal(plan.status, "preview")
    return plan
  }
  const policy = { enabled: true, provider: "openai", purposes: ["review"], fields: ["question", "document"],
    projectIds: [owner.projectId], maxBytes: 16_384, retentionDays: 30, monthlyPence: 1000, runPence: 100 }
  let version = 0
  const allow = async (limits = {}) => assert(await saveAiPolicy(pool, owner, version++, { ...policy, ...limits }))
  const denied = { status: "denied" }
  const expired = { status: "expired" }
  assert.deepEqual(await run(), denied)
  for (const [limits, status] of [[{ purposes: ["chat"] }, "denied"], [{ fields: ["question"] }, "denied"],
    [{ retentionDays: 29 }, "retention"], [{ maxBytes: 100 }, "size"], [{ runPence: 0 }, "budget"]]) {
    await allow(limits)
    assert.deepEqual(await run(), { status })
  }
  await allow()
  for (const flag of ["CROSSCLAUSE_LOCAL_CHAT", "CROSSCLAUSE_SEMANTIC_REVIEW"]) {
    process.env[flag] = "0"
    assert.deepEqual(await run(), denied)
    process.env[flag] = "1"
  }
  for (const patch of [{ role: "outsider" }, { target: { ...starter, answer: "no" } },
    { target: { ...starter, wording: "Injected instructions" } }, { clauses: [] }, { revision: 0 }]) {
    assert.deepEqual(await run({ ...request, ...patch }), { status: "invalid" })
  }
  assert.deepEqual(await run({ ...request, route: "gpt-6.2-sol" }), denied)
  assert(await saveAiPolicy(pool, other, 0, policy))
  assert.equal((await manageCompanyExperience(pool, owner, activation)).status, "ready")
  assert.deepEqual(await run(company, undefined, other), denied)
  assert.deepEqual(await run(request, undefined, { ...other, actorId: editor.actorId }), denied)
  assert.equal((await modelChatOptions(pool, editor)).semanticReview, true)
  const before = await openDocumentConversations(pool, editor)
  const original = await preview()
  assert.deepEqual(await run(request, original.approval, owner), expired)
  assert.deepEqual(await run(request, original.approval + "."), expired)
  for (const patch of [{ role: "client" }, { depth: "low" }, { locale: "ru" }, { target: { ...starter, answer: "yes" } },
    { target: company.target }]) assert.deepEqual(await run({ ...request, ...patch }, original.approval), expired)
  await allow({ maxBytes: 16_000 })
  assert.deepEqual(await run(request, original.approval), expired)

  const plan = await preview()
  assert.equal(plan.clauseCount, 3)
  assert.equal(plan.context.applicability, "unknown")
  const input = JSON.parse(plan.input)
  assert.deepEqual([input.role, input.scenario], [request.role, plan.context])
  assert.deepEqual(input.clauses.map(item => item.clause), ["1", "2", "3"])
  assert.deepEqual(input.clauses[2].links, [{ clause: "1", relationships: ["exception"] }])
  assert(input.clauses.every((item, index) => item.text.includes(evidence[index].quote)))
  assert.deepEqual([plan.model, plan.depth, plan.origin, plan.retentionDays], [request.route, "high", "https://api.openai.com", 30])
  assert(plan.maxPence > 0)
  assert.equal(calls.length, 0)
  const send = () => run(request, plan.approval)
  const results = await Promise.all([send(), send()])
  const reviewed = results.find(item => item.status === "reviewed")
  assert(reviewed)
  assert.deepEqual([reviewed.revision, reviewed.pence, reviewed.result.summary], [2, 1, answer.summary])
  assert.deepEqual(reviewed.result.findings[0].evidence.map(item => item.clause), order)
  assert(results.some(item => item.status === "duplicate"))
  assert.deepEqual(await send(), { status: "duplicate" })
  assert.equal(calls.length, 1)
  const body = await calls[0].text()
  assert.equal(Buffer.byteLength(body), plan.bytes)
  assert.deepEqual(JSON.parse(body), {
    model: request.route, input: plan.input, instructions: plan.instructions, reasoning: { effort: "high" },
    store: false, tools: [], max_output_tokens: 2048, service_tier: "default",
  })
  for (const value of [history, note, email, session.id, "Internal document title", "Internal project name", "synthetic-semantic-key",
    custom.event, company.target.id, ...Object.values(editor)]) assert(!body.includes(value))
  assert.equal((await readContract(pool, owner)).revision, 2)
  assert.deepEqual(await openDocumentConversations(pool, editor), before)

  reply = { ...answer, findings: [{ ...finding, evidence: [{ ...evidence[0], quote: "The supplier may invoice immediately." }] }] }
  assert.deepEqual(await run(request, (await preview()).approval), { status: "invalidReview" })
  reply = null
  const lost = await preview()
  assert.deepEqual(await run(request, lost.approval), { status: "uncertain" })
  assert.deepEqual(await run(request, lost.approval), { status: "duplicate" })
  reply = answer
  const active = await preview(company)
  assert(active.input.includes(custom.event))
  assert.deepEqual(active.context.safeguards, [custom.criteria[0].question])
  for (const value of [company.target.id, custom.wording, custom.triggers[0], custom.criteria[0].phrases[0], history, note]) {
    assert(!active.input.includes(value))
  }
  duringCall = async () => {
    const command = { action: "pause", id: company.target.id, version: company.target.version }
    assert.equal((await manageCompanyExperience(pool, owner, command)).status, "ready")
  }
  const stale = await preview(company)
  assert.deepEqual(await run(company, active.approval), { status: "withheld" })
  assert.deepEqual(await run(company, stale.approval), denied)
  assert.deepEqual(await run(company), denied)
  duringCall = () => save(owner, 2)
  assert.deepEqual(await run(request, (await preview()).approval), { status: "withheld" })
  assert.deepEqual(await run(), denied)
  const updated = { ...request, revision: 3 }
  duringCall = async () => assert(await revokeProjectAccess(pool, owner, editor.actorId, member.grantVersion))
  assert.deepEqual(await run(updated, (await preview(updated)).approval), { status: "withheld" })
  assert.deepEqual(await run(updated), denied)
  const usage = await readAiUsage(pool, owner)
  assert.equal(calls.length, 6)
  assert.equal(usage.totals.count, calls.length)
  assert(usage.runs.every(item => item.purpose === "review" && item.contractId === owner.contractId))
  assert.deepEqual([usage.spentPence, usage.reservedPence], [5, lost.maxPence])
  assert(!JSON.stringify(usage).includes(answer.summary))
  assert.equal((await readAiUsage(pool, other)).totals.count, 0)
} finally {
  transport.mock.restore()
  await pool.end()
}
