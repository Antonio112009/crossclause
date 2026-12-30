// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mock } from "node:test"
import { Pool } from "pg"
import { scenarioVersion } from "../../../src/lib/scenarios.ts"
import { saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { readAiUsage } from "../../../src/server/ai-usage.ts"
import { readClauseProposals, recordClauseProposal } from "../../../src/server/clause-proposals.ts"
import { readClauseRationale } from "../../../src/server/clause-rationale.ts"
import { manageCompanyExperience } from "../../../src/server/company-experience.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listOrganisations, withOrganisationRead } from "../../../src/server/organisations.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { issueProjectInvitation, registerProjectInvitee } from "../../../src/server/project-invitations.ts"
import { createProject } from "../../../src/server/projects.ts"
import { decideScenario } from "../../../src/server/scenario-decisions.ts"
import { issueScenarioTicket, readScenarioTicket } from "../../../src/server/scenario-ticket.ts"
import { runSemanticReview } from "../../../src/server/semantic-review.ts"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const secret = "synthetic-replay-secret"
const request = { target: { kind: "starter", id: "silence", version: scenarioVersion, answer: "yes" },
  revision: 2, route: "gpt-6.3-astra", depth: "high", role: "supplier", locale: "en-GB", strengthen: true }
const order = ["acceptance", "payment", "services"]
const before = ["The client has 5 days to review the work.", "Invoices require express approval.", "Regulated sites require written consent."]
const after = ["The work is deemed accepted after 5 days of silence.", "Invoices may be issued on express or deemed acceptance.", before[2]]
const draft = texts => ({ order, clauses: Object.fromEntries(order.map((id, i) => [id, {
  type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: texts[i] }] }],
}])) })
const evidence = texts => texts.map((quote, i) => ({ clause: String(i + 1), quote,
  effect: ["Sets the review period.", "Controls the payment trigger.", "Limits the rule for certain sites."][i] }))
const assessment = { summary: "Private scenario assessment", findings: [{ criterion: 1, coverage: "adverse",
  explanation: "Inaction has no defined consequence.", risk: "Payment could be delayed indefinitely.",
  question: "Can a silent client block payment?", evidence: evidence(before) }] }
const edits = [0, 1].map(i => ({ clause: String(i + 1), original: before[i], replacement: after[i],
  reason: i ? "Make billing consistent with delivery." : "Clarify the end of the review period.",
  expectedEffect: i ? "A single approval process applies." : "Both parties know when review closes." }))
const proposed = { ...assessment, edits }
const replayed = { summary: "An exception remains.", findings: [{ criterion: 1, coverage: "partial",
  explanation: "The general approval process now permits invoicing after silence.",
  risk: "Written consent could still delay the supplier at regulated sites.",
  question: "Does the site require additional consent?", evidence: evidence(after) }] }
const calls = []
let output
let onDispatch
const transport = mock.method(globalThis, "fetch", async (_url, options) => {
  calls.push(JSON.parse(options.body))
  if (onDispatch) await onDispatch()
  if (!output) throw Error("Simulated delivery failure")
  return Response.json({ model: request.route, status: "completed", usage: { input_tokens: 100, output_tokens: 100 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify(output) }] }] })
})

try {
  const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const owner = { actorId, organisationId, projectId: randomUUID() }
  assert(await createProject(pool, owner, owner.projectId, "Private project"))
  const email = "scenario-reviewer@example.test"
  const invitation = await issueProjectInvitation(pool, randomUUID(), owner, { id: randomUUID(), email, role: "editor" })
  assert(await registerProjectInvitee(pool, invitation.token, { email, name: "Reviewer", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD }))
  const member = (await listProjectAccess(pool, owner)).find(item => item.email === email)
  const grant = { enabled: true, provider: "openai", purposes: ["review", "drafting"], fields: ["question", "document"],
    projectIds: [owner.projectId], maxBytes: 16_384, retentionDays: 30, monthlyPence: 1000, runPence: 100 }
  let version = 0
  const allow = async (purposes = grant.purposes) => assert(await saveAiPolicy(pool, owner, version++, { ...grant, purposes }))
  const create = async () => {
    const scope = { ...owner, contractId: randomUUID() }
    assert(await createContract(pool, scope, "Private agreement"))
    assert.equal((await saveContract(pool, scope, { base: 1, requestId: randomUUID(), draft: draft(before) })).revision, 2)
    return { ...scope, actorId: member.id }
  }
  const team = scope => ({ ...scope, actorId })
  const proposals = async (scope, clause) => (await readClauseProposals(pool, team(scope), { clause })).entries
  const check = async (scope, revision, texts) => {
    const current = await readContract(pool, team(scope))
    assert.equal(current.revision, revision)
    assert.deepEqual(current.draft, draft(texts))
  }
  const review = (scope, input, approval) => runSemanticReview(pool, scope, secret, input, approval)
  const decide = (scope, input) => decideScenario(pool, scope, secret, input)
  const offer = async (scope, input = request) => {
    const preview = await review(scope, input)
    assert.equal(preview.status, "preview")
    const count = calls.length
    output = proposed
    const response = await review(scope, input, preview.approval)
    assert.equal(calls.length, count + 1)
    assert.equal(response.status, "reviewed")
    const { ticket, edits: changes, replay } = response.proposal
    assert.deepEqual(changes.map(edit => [edit.clause, edit.original, edit.replacement]),
      edits.map((edit, i) => [order[i], edit.original, edit.replacement]))
    assert.equal(replay.status, "preview")
    assert.deepEqual(replay.context, preview.context)
    assert.deepEqual(JSON.parse(replay.input).clauses.map(item => item.text), after)
    return { ticket, changes, replay }
  }
  const accept = ({ ticket, replay }) => ({ action: "accept", ticket, replayApproval: replay.approval })
  const main = await create()
  const other = await create()
  await allow(["review"])
  assert.equal((await review(main, request)).status, "denied")
  const { strengthen, ...plain } = request
  const readOnly = await review(main, plain)
  assert.equal(readOnly.status, "preview")
  await allow()
  const basic = await review(main, plain)
  assert.equal((await review(main, request, basic.approval)).status, "expired")
  assert.equal(calls.length, 0)

  const first = await offer(main)
  const action = accept(first)
  assert.equal(first.replay.instructions, basic.instructions)
  assert.notEqual(calls[0].instructions, basic.instructions)
  const future = Date.now() + 31 * 60_000
  const clock = mock.method(Date, "now", () => future)
  try { assert.equal((await decide(main, action)).status, "expired") } finally { clock.mock.restore() }
  // A newly installed starter catalogue can invalidate a still-signed set.
  const previous = readScenarioTicket(secret, main, first.ticket)
  previous.request.target.version = 0
  assert.equal((await decide(main, { ...action, ticket: issueScenarioTicket(secret, main, previous) })).status, "stale")
  for (const invalid of [{ ...action, ticket: action.ticket + "x" }, { ...action, edits: first.changes.slice(0, 1) },
    { ...action, replayApproval: basic.approval }, { action: "reject", ticket: action.ticket, reason: " " }]) {
    assert.notEqual((await decide(main, invalid)).status, "saved")
  }
  for (const scope of [other, team(main)]) assert.notEqual((await decide(scope, action)).status, "saved")
  await check(main, 2, before)
  for (const clause of order) assert.deepEqual(await proposals(main, clause), [])
  assert.equal(calls.length, 1)

  // Independent database reads during dispatch prove the batch is committed before the recheck.
  output = replayed
  onDispatch = () => check(main, 3, after)
  const results = await Promise.all([decide(main, action), decide(main, action)])
  onDispatch = undefined
  assert(results.every(item => item.status === "saved" && item.revision === 3))
  assert.deepEqual(results.map(item => item.replay?.status).sort(), ["duplicate", "reviewed"])
  const saved = results.find(item => item.replay.status === "reviewed")
  assert.deepEqual(saved.local, { before: "missing", after: "protected" })
  assert.equal(saved.update.revision, 3)
  assert.deepEqual(saved.update.draft, draft(after))
  assert.equal(saved.replay.revision, 3)
  assert.equal(saved.replay.result.findings[0].risk, replayed.findings[0].risk)
  assert.equal(saved.replay.proposal, undefined)
  assert.equal((await decide(main, action)).revision, 3)
  assert.equal(calls.length, 2)
  const payload = calls[1]
  assert.equal(payload.input, first.replay.input)
  assert.equal(payload.instructions, first.replay.instructions)
  assert.deepEqual(payload.reasoning, calls[0].reasoning)
  assert.equal(payload.model, calls[0].model)
  assert.deepEqual(JSON.parse(payload.input).scenario, JSON.parse(calls[0].input).scenario)
  assert.equal(JSON.parse(payload.input).role, request.role)
  await check(main, 3, after)
  const audit = await withOrganisationRead(pool, team(main), async client => (await client.query(`
    SELECT created_by, proposal_batch, (SELECT count(*)::integer FROM crossclause.clause_proposal_decision d
      WHERE (d.organisation_id, d.project_id, d.contract_id, d.batch_id, d.applied_revision) =
        (r.organisation_id, r.project_id, r.contract_id, r.request_id, r.revision)) AS applied
    FROM crossclause.contract_revision r WHERE (organisation_id, project_id, contract_id, revision) = ($1, $2, $3, 3)
  `, [organisationId, main.projectId, main.contractId])).rows[0])
  assert.equal(audit.created_by, member.id)
  assert.equal(audit.proposal_batch, true)
  assert.equal(audit.applied, 2)
  for (const [i, edit] of edits.entries()) {
    const clause = order[i]
    const entries = await proposals(main, clause)
    assert.equal(entries.length, 1)
    const [item] = entries
    assert.deepEqual([item.status, item.author, item.revision, item.original, item.replacement, item.expectedEffect],
      ["accepted", "Reviewer", 2, edit.original, edit.replacement, edit.expectedEffect])
    assert(item.reason.includes(edit.reason) && item.reason.includes(request.route))
    const rationale = await readClauseRationale(pool, team(main), { clause, revision: 3 })
    assert.equal(rationale.entries.length, 1)
    const [entry] = rationale.entries
    assert.deepEqual([entry.origin, entry.revision, entry.outcome, entry.reason], [{ number: item.number, revision: 2 }, 3, "change", item.reason])
    for (const privateText of [assessment.summary, assessment.findings[0].risk, assessment.findings[0].question,
      first.ticket, member.id, email]) assert(!JSON.stringify([entries, rationale, payload]).includes(privateText))
  }
  assert.deepEqual(await proposals(main, "services"), [])

  const refusal = await offer(other)
  const reject = { ticket: refusal.ticket, action: "reject", reason: "The parties have not agreed to this." }
  const declined = await decide(other, reject)
  assert.deepEqual([declined.status, declined.revision], ["saved", null])
  assert.deepEqual(await decide(other, reject), declined)
  assert.notEqual((await decide(other, accept(refusal))).status, "saved")
  for (const clause of order.slice(0, 2)) {
    const [item] = await proposals(other, clause)
    assert.deepEqual([item.status, item.dispositionReason], ["rejected", reject.reason])
  }
  assert.equal(calls.length, 3)
  await check(other, 2, before)
  const free = await offer(other)
  const local = await decide(other, { ticket: free.ticket, action: "accept" })
  assert.deepEqual([local.status, local.revision, local.replay], ["saved", 3, undefined])
  assert.deepEqual(local.local, saved.local)
  assert.equal((await decide(other, accept(free))).replay.status, "duplicate")
  assert.equal(calls.length, 4)
  await check(other, 3, after)

  // An unrelated proposal already owns the last edit ID. The first must also roll back.
  const collision = await create()
  const group = await offer(collision)
  const last = group.changes.at(-1)
  const inserted = await recordClauseProposal(pool, team(collision), { ...last, revision: 2, range: last,
    replacement: "This is a separate proposal.", scenario: "", sources: [] })
  assert.equal(inserted.status, "saved")
  assert.notEqual((await decide(collision, accept(group))).status, "saved")
  assert.deepEqual(await proposals(collision, "acceptance"), [])
  await check(collision, 2, before)

  const pending = await create()
  const stale = await offer(pending)
  const changed = [...before.slice(0, 2), "Separate changes by the owner."]
  assert.equal((await saveContract(pool, team(pending), { base: 2, requestId: randomUUID(), draft: draft(changed) })).revision, 3)
  assert.equal((await decide(pending, accept(stale))).status, "stale")
  await check(pending, 3, changed)
  assert.deepEqual(await proposals(pending, "payment"), [])

  const company = await create()
  const id = randomUUID()
  const activate = { action: "activate", id, version: 0, spec: { topic: "acceptance", scope: "all", safeguards: ["deadline"] } }
  assert.equal((await manageCompanyExperience(pool, team(company), activate)).status, "ready")
  const active = await offer(company, { ...request, target: { kind: "company", id, version: 1 } })
  assert.equal((await manageCompanyExperience(pool, team(company), { action: "pause", id, version: 1 })).status, "ready")
  assert.equal((await decide(company, accept(active))).status, "stale")
  const priorGrant = await offer(company)
  await allow(["review"])
  assert.equal((await decide(company, accept(priorGrant))).status, "denied")
  await allow()
  assert.equal((await decide(company, accept(priorGrant))).status, "denied")
  await check(company, 2, before)
  assert.equal(calls.length, 8)

  const late = await offer(company)
  output = null
  const failed = await decide(company, accept(late))
  assert.deepEqual([failed.status, failed.revision, failed.replay.status], ["saved", 3, "uncertain"])
  assert.deepEqual(failed.local, saved.local)
  assert.equal((await decide(company, accept(late))).revision, 3)
  assert.equal(calls.length, 10)
  await check(company, 3, after)

  const removed = await create()
  const denied = await offer(removed)
  assert(await revokeProjectAccess(pool, owner, member.id, member.grantVersion))
  assert.equal((await decide(removed, accept(denied))).status, "denied")
  await check(removed, 2, before)
  const usage = await readAiUsage(pool, owner)
  assert.equal(calls.length, 11)
  assert.equal(usage.totals.count, calls.length)
  assert.deepEqual([usage.spentPence, usage.reservedPence], [10, late.replay.maxPence])
} finally {
  transport.mock.restore()
  await pool.end()
}
