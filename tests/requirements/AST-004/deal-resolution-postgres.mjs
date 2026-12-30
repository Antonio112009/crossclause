// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mock } from "node:test"
import { Pool } from "pg"
import { saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { readAiUsage } from "../../../src/server/ai-usage.ts"
import { readClauseProposals, recordClauseProposal } from "../../../src/server/clause-proposals.ts"
import { createContract, readContract } from "../../../src/server/contracts.ts"
import { reviewDeal } from "../../../src/server/deal-consistency.ts"
import { planDeal, decideDeal } from "../../../src/server/deal-resolution.ts"
import { recordRound } from "../../../src/server/negotiation-history.ts"
import { listOrganisations, withOrganisationRead } from "../../../src/server/organisations.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { issueProjectInvitation, registerProjectInvitee } from "../../../src/server/project-invitations.ts"
import { createProject } from "../../../src/server/projects.ts"
import { draft, old, revise, setupDeal } from "../REV-017/deal-example.mjs"
import { confirmed, corrections, rechecked } from "../REV-017/deal-fixture.mjs"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const secret = randomUUID()
const calls = []
let output, onDispatch
const transport = mock.method(globalThis, "fetch", async (_url, options) => {
  const body = JSON.parse(options.body)
  calls.push(body)
  if (onDispatch) await onDispatch()
  return Response.json({ model: body.model, status: "completed", usage: { input_tokens: 255, output_tokens: 155 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify(output) }] }] })
})

try {
  const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const owner = { actorId, organisationId, projectId: randomUUID() }
  assert(await createProject(pool, owner, owner.projectId, "Resolution project"))
  const email = "resolution@example.test"
  const invitation = await issueProjectInvitation(pool, randomUUID(), owner, { id: randomUUID(), email, role: "editor" })
  assert(await registerProjectInvitee(pool, invitation.token, { email, name: "Reviewer", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD }))
  const member = (await listProjectAccess(pool, owner)).find(item => item.email === email)
  let version = 0
  const grant = async (purposes = ["review", "drafting"]) => assert(await saveAiPolicy(pool, owner, version++, {
    enabled: true, provider: "openai", purposes, fields: ["question", "document", "deal"],
    projectIds: [owner.projectId], maxBytes: 16_384, retentionDays: 30, monthlyPence: 10000, runPence: 200,
  }))
  async function fixture() {
    const author = { ...owner, contractId: randomUUID() }
    assert(await createContract(pool, author, "Site development"))
    const { earlier, round, sources } = await setupDeal(pool, author)
    sources[2].priority = "source"
    const scope = { ...author, actorId: member.id }
    const request = { revision: 2, route: "gpt-6.3-astra", depth: "high", locale: "ru", sources }
    const review = async () => {
      output = { findings: confirmed }
      const preview = await reviewDeal(pool, scope, secret, request)
      assert.equal(preview.status, "preview")
      const report = await reviewDeal(pool, scope, secret, request, preview.approval)
      assert.equal(report.status, "reviewed")
      return report.resolution
    }
    const plan = (ticket, approval, ids = [4, 3]) => planDeal(pool, scope, secret, ticket, ids, approval)
    const offer = async () => {
      const ticket = await review()
      const preview = await plan(ticket)
      assert.equal(preview.status, "preview")
      output = corrections
      const answer = await plan(ticket, preview.approval)
      assert.equal(answer.status, "planned")
      assert.equal(answer.proposal.replay.status, "preview")
      return answer.proposal
    }
    const decide = input => decideDeal(pool, scope, secret, input)
    const entries = async clause => (await readClauseProposals(pool, author, { clause })).entries
    const current = () => readContract(pool, author)
    return { author, scope, earlier, round, request, review, plan, offer, decide, entries, current }
  }

  const accept = ({ ticket, replay }) => ({ ticket, action: "accept", replayApproval: replay.approval })
  const main = await fixture()
  await grant(["review"])
  assert.equal(await main.review(), undefined)
  await grant()
  const basis = await main.review()
  assert(basis)
  for (const choice of [[], [1], [2], [4, 4], [3, 5], ["4"], [0], [null]]) {
    assert.equal((await main.plan(basis, undefined, choice)).status, "invalid")
  }
  assert.equal((await main.plan(basis + "x")).status, "invalid")
  assert.equal((await planDeal(pool, main.author, secret, basis, [3])).status, "invalid")
  const preview = await main.plan(basis)
  assert.equal(preview.status, "preview")
  const planned = JSON.parse(preview.input)
  assert.deepEqual(planned.targets.map(item => item.finding), [3, 4])
  assert.deepEqual(planned.sources, JSON.parse(calls.at(-1).input).sources)
  for (const hidden of [main.round.party, main.round.label, main.round.reply, confirmed[2].impact, basis, main.scope.actorId]) {
    assert(!preview.input.includes(hidden))
  }
  assert.equal((await main.plan(basis, preview.approval, [4])).status, "expired")
  assert.equal(calls.length, 2)
  output = { ...corrections, edits: corrections.edits.slice(1) }
  assert.equal((await main.plan(basis, preview.approval)).status, "invalidReview")
  assert.equal((await main.plan(basis, preview.approval)).status, "duplicate")
  output = { summary: "Which delivery schedule should take priority?", edits: [] }
  const question = await main.plan(basis, (await main.plan(basis)).approval)
  assert.equal(question.summary, output.summary)
  assert.equal(question.proposal, undefined)
  assert.deepEqual(await main.entries("payment"), [])

  const group = await main.offer()
  const action = accept(group)
  const before = calls.length
  for (const input of [{ ...action, ticket: basis }, { ...action, ticket: action.ticket + "x" },
    { ...action, replayApproval: preview.approval }, { ...action, edits: group.edits.slice(1) },
    { ticket: group.ticket, action: "reject", reason: " " }]) assert.notEqual((await main.decide(input)).status, "saved")
  assert.equal((await decideDeal(pool, main.author, secret, action)).status, "invalid")
  process.env.CROSSCLAUSE_DEAL_CONSISTENCY = "0"
  assert.equal((await main.decide(action)).status, "denied")
  assert.equal((await main.plan(basis)).status, "denied")
  process.env.CROSSCLAUSE_DEAL_CONSISTENCY = "1"
  const future = Date.now() + 31 * 60_000
  const clock = mock.method(Date, "now", () => future)
  try {
    assert.equal((await main.decide(action)).status, "expired")
    assert.equal((await main.plan(basis)).status, "expired")
  } finally { clock.mock.restore() }
  assert.equal(calls.length, before)
  assert.equal((await main.current()).revision, 2)

  output = { findings: rechecked }
  onDispatch = async () => assert.equal((await main.current()).revision, 3)
  const twins = await Promise.all([main.decide(action), main.decide(action)])
  onDispatch = undefined
  assert(twins.every(result => result.status === "saved" && result.revision === 3))
  assert.deepEqual(twins.map(item => item.replay.status).sort(), ["duplicate", "reviewed"])
  assert.equal(calls.length, before + 1)
  const after = calls.at(-1)
  assert.equal(after.input, group.replay.input)
  assert.equal(after.instructions, group.replay.instructions)
  assert.equal(after.model, calls.at(-2).model)
  assert.deepEqual(after.reasoning, calls.at(-2).reasoning)
  const actual = JSON.parse(after.input)
  assert.deepEqual(actual.sources, planned.sources)
  assert.deepEqual(actual.clauses.map(item => item.text), [draft[0].replace("45", "21"), old[1], draft[2]])
  assert.deepEqual(Object.keys(actual), ["clauses", "sources"])
  assert.equal((await main.decide(action)).replay.status, "duplicate")
  assert.equal((await main.plan(basis)).status, "denied")
  const audit = await withOrganisationRead(pool, main.scope, async client => (await client.query(`
    SELECT created_by, proposal_batch FROM crossclause.contract_revision
    WHERE (organisation_id, project_id, contract_id, revision) = ($1, $2, $3, 3)
  `, [organisationId, owner.projectId, main.scope.contractId])).rows[0])
  assert.deepEqual(audit, { created_by: member.id, proposal_batch: true })
  for (const clause of ["payment", "services"]) {
    const entries = await main.entries(clause)
    assert.equal(entries.length, 1)
    assert.equal(entries[0].status, "accepted")
    assert(entries[0].reason.includes(main.request.route))
    for (const hidden of [corrections.summary, main.round.reply, confirmed[3].impact, basis, group.ticket]) {
      assert(!JSON.stringify(entries).includes(hidden))
    }
  }
  assert.deepEqual(await main.entries("termination"), [])

  const other = await fixture()
  const refusal = await other.offer()
  const reject = { ticket: refusal.ticket, action: "reject", reason: "Confirm timing with the team." }
  const count = calls.length
  assert.deepEqual(await other.decide(reject), { status: "saved", revision: null })
  assert.deepEqual(await other.decide(reject), { status: "saved", revision: null })
  assert.notEqual((await other.decide(accept(refusal))).status, "saved")
  assert.equal((await other.current()).revision, 2)
  assert.equal((await other.entries("payment"))[0].status, "rejected")
  assert.equal(calls.length, count)
  const free = await other.offer()
  const freeCount = calls.length
  assert.equal((await other.decide({ ticket: free.ticket, action: "accept" })).revision, 3)
  assert.equal((await other.decide(accept(free))).replay.status, "duplicate")
  assert.equal(calls.length, freeCount)

  const pending = await fixture()
  const staleRecord = accept(await pending.offer())
  await revise(pool, pending.earlier, 2, [...old.slice(0, 2), "Updated historical term."])
  assert.equal((await pending.decide(staleRecord)).status, "stale")
  pending.request.sources[2].head = 3
  const staleRound = accept(await pending.offer())
  assert.equal((await recordRound(pool, pending.author, { ...pending.round, id: randomUUID(), previous: 1 })).status, "saved")
  assert.equal((await pending.decide(staleRound)).status, "stale")
  Object.assign(pending.request.sources[3], { number: 2, latest: 2 })
  const outdated = accept(await pending.offer())
  await revise(pool, pending.author, 2, [...draft.slice(0, 2), "Updated termination clause."])
  assert.equal((await pending.decide(outdated)).status, "stale")
  assert.deepEqual(await pending.entries("services"), [])

  const collision = await fixture()
  const competing = await collision.offer()
  const last = competing.edits.at(-1)
  const inserted = await recordClauseProposal(pool, collision.author, { ...last, revision: 2, range: last,
    replacement: "A different proposal.", scenario: "", sources: [] })
  assert.equal(inserted.status, "saved")
  assert.notEqual((await collision.decide(accept(competing))).status, "saved")
  assert.deepEqual(await collision.entries("services"), [])
  assert.equal((await collision.current()).revision, 2)

  const ownHistory = await fixture()
  await revise(pool, ownHistory.author, 2, old)
  await revise(pool, ownHistory.author, 3, draft)
  ownHistory.request.revision = 4
  Object.assign(ownHistory.request.sources[2], { id: ownHistory.scope.contractId, head: 4, revision: 3 })
  const same = accept(await ownHistory.offer())
  output = { findings: rechecked }
  const saved = await ownHistory.decide(same)
  assert.equal(saved.revision, 5)
  assert.equal(saved.replay.status, "reviewed")
  assert.deepEqual(JSON.parse(calls.at(-1).input).sources, planned.sources)

  const failed = await fixture()
  const invalidReplay = accept(await failed.offer())
  output = { findings: [] }
  const kept = await failed.decide(invalidReplay)
  assert.equal(kept.replay.status, "invalidReview")
  assert.equal((await failed.current()).revision, 3)
  const delayed = await fixture()
  const late = accept(await delayed.offer())
  output = { findings: rechecked }
  onDispatch = () => revise(pool, delayed.earlier, 2, [...old.slice(0, 2), "Changed during recheck."])
  assert.equal((await delayed.decide(late)).replay.status, "withheld")
  onDispatch = undefined
  assert.equal((await delayed.current()).revision, 3)

  const restricted = await fixture()
  const changedPolicy = accept(await restricted.offer())
  await grant(["review"])
  assert.equal((await restricted.decide(changedPolicy)).status, "denied")
  await grant()
  assert.equal((await restricted.decide(changedPolicy)).status, "denied")
  const revoked = accept(await restricted.offer())
  await revokeProjectAccess(pool, owner, member.id, member.grantVersion)
  assert.equal((await restricted.decide(revoked)).status, "denied")
  assert.equal((await restricted.current()).revision, 2)
  assert.equal((await readAiUsage(pool, owner)).totals.count, calls.length)
} finally {
  transport.mock.restore()
  await pool.end()
}
