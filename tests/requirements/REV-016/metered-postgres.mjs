// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mock } from "node:test"
import { Pool } from "pg"
import { referenceVariable } from "../../../src/lib/contract-references.ts"
import { saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { readAiUsage } from "../../../src/server/ai-usage.ts"
import { linkContractClause } from "../../../src/server/contract-references.ts"
import { runContractTest } from "../../../src/server/contract-tests.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listOrganisations } from "../../../src/server/organisations.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { acceptProjectInvitation, issueProjectInvitation, registerProjectInvitee } from "../../../src/server/project-invitations.ts"
import { createProject } from "../../../src/server/projects.ts"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const before = "Payment falls due five days after delivery."
const after = "Payment falls due only after the client gives written approval."
const definition = {
  title: "Confidential collection plan", role: "supplier", baseline: 2, clause: "payment",
  expectation: "We can collect payment even if the client goes silent.",
  facts: [
    { party: "client", kind: "confirmed", text: "The client often responds late.", source: "Private log of calls" },
    { party: "company", kind: "unknown", text: "We have credit insurance.", source: "Internal board minute" },
  ],
}
const answer = {
  summary: "Approval may delay collection.",
  findings: [{
    change: "weaker", reason: "A fixed payment date has been replaced with a client decision.",
    company: "We may need to finance the gap.", client: "The client can delay approval.",
    next: "Ask for a deadline for written objections.",
    evidence: [{ side: "before", key: "C2", quote: before }, { side: "after", key: "C2", quote: after }],
  }],
}
const calls = []
let reply = answer
let duringCall
const transport = mock.method(globalThis, "fetch", async (url, options) => {
  calls.push(new Request(url, options))
  if (duringCall) await duringCall()
  return Response.json({ status: "completed", model: "gpt-6.3-astra", usage: { input_tokens: 100, output_tokens: 100 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify(reply) }] }] })
})
const text = value => ({ type: "text", text: value })
async function revise(scope, base, content) {
  const paragraph = content => ({ type: "doc", content: [{ type: "paragraph", content }] })
  const draft = { order: ["payment", "services"],
    clauses: { payment: paragraph(content), services: paragraph([text("Private unlinked provision " + base)]) } }
  assert.equal((await saveContract(pool, scope, { base, requestId: randomUUID(), draft })).revision, base + 1)
}
const ref = ({ id, version }) => ({ id, version })
const denied = { status: "denied" }
const stale = { status: "stale" }
const expired = { status: "expired" }

try {
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const agreement = { organisationId, actorId, projectId: randomUUID(), contractId: randomUUID() }
  const schedule = { organisationId, actorId, projectId: randomUUID(), contractId: randomUUID() }
  for (const scope of [agreement, schedule]) {
    assert(await createProject(pool, scope, scope.projectId, "Private project"))
    assert(await createContract(pool, scope, "Secret contract name"))
  }
  const link = randomUUID()
  await revise(schedule, 1, [text(before)])
  assert(await linkContractClause(pool, agreement, { ...schedule, id: link, clause: "payment", revision: 2,
    relationship: "obligation", wording: "the schedule" }))
  await revise(agreement, 1, [text("Payment follows "), { type: "textVariable", attrs: referenceVariable(link, "the schedule") }])
  const email = "contract-test-editor@example.test"
  const invite = scope => issueProjectInvitation(pool, randomUUID(), scope, { id: randomUUID(), email, role: "editor" })
  assert(await registerProjectInvitee(pool, (await invite(agreement)).token,
    { name: "Editor", email, password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD }))
  const { id } = (await listProjectAccess(pool, agreement)).find(person => person.email === email)
  assert(await acceptProjectInvitation(pool, (await invite(schedule)).token, id))
  const editor = { ...agreement, actorId: id }
  const run = (operation, scope = editor) => runContractTest(pool, scope, "synthetic-secret", operation)
  const create = { action: "save", revision: 2, definition }
  for (const patch of [{ facts: [] }, { facts: Array(9).fill(definition.facts[0]) }, { baseline: 3 },
    { facts: [{ ...definition.facts[0], kind: "assumed" }] }, { pins: [] }]) {
    assert.deepEqual(await run({ ...create, definition: { ...definition, ...patch } }), { status: "invalid" })
  }
  const original = await run(create)
  assert.equal(original.status, "saved")
  const initial = ref(original.test)
  const compare = test => ({ action: "compare", revision: 2, test })
  assert.deepEqual(await run({ action: "list" }, agreement), { status: "listed", tests: [] })
  assert.deepEqual(await run(compare(initial), agreement), stale)
  assert.deepEqual(await run({ action: "delete", test: initial }, agreement), stale)
  const first = await run(compare(initial))
  assert.equal(first.status, "compared")
  assert.deepEqual(first.comparison.before, first.comparison.after)
  assert.deepEqual(first.comparison.before.map(row => row.revision), [2, 2])

  // Change only the schedule, then the private facts. The original schedule must stay pinned.
  await revise(schedule, 2, [text(after)])
  const revised = { ...definition, facts: [...definition.facts,
    { party: "company", kind: "hypothetical", text: "Funding may run out next month.", source: "" }] }
  const update = { ...create, test: initial, definition: revised }
  const saved = await run(update)
  assert.equal(saved.status, "saved")
  assert.deepEqual(await run(update), stale)
  assert.deepEqual(await run(compare(initial)), stale)
  assert.deepEqual(await run({ action: "list" }), { status: "listed", tests: [saved.test] })
  const test = ref(saved.test)
  const local = await run(compare(test))
  assert.equal(local.status, "compared")
  assert.deepEqual(local.comparison.before, first.comparison.before)
  assert.deepEqual(local.comparison.after.map(row => row.revision), [2, 3])
  assert.equal(local.comparison.after[1].text, after)
  const request = { action: "review", revision: 2, test, depth: "high", locale: "en-GB", route: "gpt-6.3-astra" }
  const preview = async () => {
    const result = await run(request)
    assert.equal(result.status, "preview")
    return result
  }
  const send = (plan, patch = {}) => run({ ...request, approval: plan.approval, ...patch })
  const policy = { enabled: true, provider: "openai", purposes: ["review"], fields: ["question", "document", "deal"],
    projectIds: [agreement.projectId, schedule.projectId], maxBytes: 16384, retentionDays: 30, monthlyPence: 1000, runPence: 100 }
  let version = 0
  const allow = async (limits = {}) => assert(await saveAiPolicy(pool, agreement, version++, { ...policy, ...limits }))
  assert.deepEqual(await run(request), denied)
  for (const [limits, status] of [[{ fields: ["question", "document"] }, "denied"],
    [{ projectIds: [agreement.projectId] }, "denied"], [{ runPence: 0 }, "budget"], [{ maxBytes: 200 }, "size"]]) {
    await allow(limits)
    assert.deepEqual(await run(request), { status })
    assert.deepEqual(await run(compare(test)), local)
  }
  await allow()
  for (const flag of ["CROSSCLAUSE_LOCAL_CHAT", "CROSSCLAUSE_SEMANTIC_REVIEW"]) {
    process.env[flag] = "0"
    assert.deepEqual(await run(request), denied)
    assert.deepEqual(await run(compare(test)), local)
    process.env[flag] = "1"
  }
  assert.deepEqual(await run(request, agreement), denied)
  assert.deepEqual(await run({ ...request, test: initial }), denied)
  assert.deepEqual(await run({ ...request, facts: [] }), { status: "invalid" })
  const earlier = await preview()
  assert.deepEqual(earlier.comparison, local.comparison)
  const payload = JSON.parse(earlier.input)
  assert.deepEqual(payload.facts, revised.facts.map(({ party, kind, text }) => ({ party, kind, text })))
  assert.deepEqual([payload.role, payload.expectation], [definition.role, definition.expectation])
  assert.deepEqual(payload.before.map(item => [item.document, item.key]), [["D1", "C1"], ["D2", "C2"]])
  assert.deepEqual(payload.before[0].links, [{ to: "C2", type: "obligation" }])
  assert.deepEqual([payload.before[1].text, payload.after[1].text], [before, after])
  assert.deepEqual(await send(earlier, { depth: "low" }), expired)
  assert.deepEqual(await send(earlier, { approval: earlier.approval + "." }), expired)
  // The linked provision stays verbatim identical. An unrelated edit still creates a new saved source.
  await revise(schedule, 3, [text(after)])
  assert.deepEqual(await send(earlier), expired)
  const plan = await preview()
  assert.equal(plan.comparison.after[1].revision, 4)
  assert.equal(plan.comparison.after[1].text, earlier.comparison.after[1].text)
  assert(plan.maxPence > 0)
  assert.equal(calls.length, 0)
  const results = await Promise.all([send(plan), send(plan)])
  assert.deepEqual(results.map(item => item.status).sort(), ["duplicate", "reviewed"])
  const reviewed = results.find(item => item.status === "reviewed")
  assert.equal(reviewed.assessment.conditional, true)
  assert.equal(reviewed.assessment.findings[0].change, "weaker")
  assert.deepEqual(reviewed.assessment.findings[0].evidence.map(row => row.key), Array(2).fill(local.comparison.before[1].key))
  assert.deepEqual(await send(plan), { status: "duplicate" })
  assert.equal(calls.length, 1)
  const body = await calls[0].text()
  assert.equal(Buffer.byteLength(body), plan.bytes)
  assert.deepEqual(JSON.parse(body), { model: request.route, input: plan.input, instructions: plan.instructions,
    reasoning: { effort: "high" }, store: false, tools: [], max_output_tokens: 2048, service_tier: "default" })
  for (const privateValue of [definition.title, ...definition.facts.map(item => item.source), email, test.id, link,
    ...Object.values(editor), ...Object.values(schedule), "Private unlinked", "Private project", "Secret contract name"]) {
    assert(!body.includes(privateValue))
  }

  reply = { ...answer, findings: [{ ...answer.findings[0], evidence: [] }] }
  assert.deepEqual(await send(await preview()), { status: "invalidReview" })
  assert.equal((await readAiUsage(pool, agreement)).spentPence, 2)
  reply = answer
  // Changing only a private source advances the test version even when the provider input is identical.
  const prior = await preview()
  const sources = { ...revised, facts: revised.facts.map(fact => ({ ...fact, source: "New private source" })) }
  const replacement = await run({ ...create, test, definition: sources })
  assert.equal(replacement.status, "saved")
  assert.deepEqual(await send(prior), denied)
  request.test = ref(replacement.test)
  assert.equal((await preview()).input, prior.input)
  assert.deepEqual(await send(prior), expired)
  duringCall = () => revise(schedule, 4, [text("Payment falls due in sixty days.")])
  assert.deepEqual(await send(await preview()), { status: "withheld" })
  const member = (await listProjectAccess(pool, schedule)).find(person => person.id === id)
  duringCall = async () => assert(await revokeProjectAccess(pool, schedule, id, member.grantVersion))
  assert.deepEqual(await send(await preview()), { status: "withheld" })
  assert.deepEqual(await run(request), denied)
  assert.deepEqual(await run(compare(request.test)), { status: "incomplete" })
  assert.equal((await readContract(pool, agreement)).revision, 2)
  const usage = await readAiUsage(pool, agreement)
  assert.equal(calls.length, 4)
  assert.equal(usage.totals.count, calls.length)
  assert.deepEqual([usage.spentPence, usage.reservedPence], [4, 0])
  assert(usage.runs.every(item => item.contractId === agreement.contractId && item.purpose === "review"))
  assert(!JSON.stringify(usage).includes(answer.summary))
} finally {
  transport.mock.restore()
  await pool.end()
}
