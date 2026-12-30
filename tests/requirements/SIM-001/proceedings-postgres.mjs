// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mock } from "node:test"
import { Pool } from "pg"
import { disabledAiPolicy } from "../../../src/lib/ai-policy.ts"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { createContract, saveContract } from "../../../src/server/contracts.ts"
import { openDocumentConversations, startDocumentConversation } from "../../../src/server/document-conversations.ts"
import { listOrganisations, withOrganisationRead } from "../../../src/server/organisations.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { issueProjectInvitation, registerProjectInvitee } from "../../../src/server/project-invitations.ts"
import { createProject } from "../../../src/server/projects.ts"
import { runSimulation } from "../../../src/server/simulation.ts"
import { committedPence } from "../../../src/lib/simulation.ts"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const calls = []
const wording = "The balance is payable on acceptance."
const paragraph = text => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] })
const citations = [{ clause: "1", quote: wording }]
const record = {
  claimant: { strength: "The work was used.", weakness: "No signed receipt.", concession: "An inspection window." },
  respondent: { strength: "Sign-off is unclear.", weakness: "Use could imply acceptance.", concession: "Pay for the part used." },
  disputed: "Which version was used?", missing: "Publication logs.", reasoning: "Acceptance remains contested.", citations,
}
let invalid = "respondent"
let interrupt
const transport = mock.method(globalThis, "fetch", async (url, options) => {
  assert.equal(url, "https://api.openai.com/v1/responses")
  const body = JSON.parse(options.body)
  const payload = JSON.parse(body.input)
  calls.push(payload)
  if (interrupt) await interrupt()
  const { role, round } = payload
  const result = role === "arbiter" ? record : { argument: role + " argument " + round, citations }
  if (invalid === role) return Response.json({ model: body.model, status: "completed", usage: { input_tokens: 110, output_tokens: 50 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: '{"winner":"claimant"}' }] }] })
  return Response.json({ model: body.model, status: "completed", usage: { input_tokens: 100, output_tokens: 100 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify(result) }] }] })
})

try {
  const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
  const [org] = await listOrganisations(pool, actorId)
  const owner = { actorId, organisationId: org.id, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, owner, owner.projectId, "Dispute sessions"))
  assert(await createContract(pool, owner, "Supplier terms"))
  const email = "litigation-editor@example.test"
  const invite = await issueProjectInvitation(pool, randomUUID(), owner, { id: randomUUID(), email, role: "editor" })
  assert(await registerProjectInvitee(pool, invite.token, { email, name: "Editor", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD }))
  const member = (await listProjectAccess(pool, owner)).find(member => member.email === email)
  const editor = { ...owner, actorId: member.id }
  const conversation = randomUUID()
  for (const scope of [owner, editor]) assert(await startDocumentConversation(pool, scope, conversation, "Disputes"))
  const save = async (base, text) => assert.equal((await saveContract(pool, owner, {
    base, requestId: randomUUID(), draft: { order: ["payment", "acceptance"],
      clauses: { payment: paragraph(text), acceptance: paragraph("Acceptance requires written notice.") } },
  })).status, "saved")
  await save(1, wording)
  let grant = 0
  const allow = async (override = {}) => assert(await saveAiPolicy(pool, owner, grant++, {
    enabled: true, provider: "openai", purposes: ["review"], projectIds: [owner.projectId],
    fields: ["question", "document", "history"], maxBytes: 32000, retentionDays: 30, monthlyPence: 2000, runPence: 500,
    ...override,
  }))
  const model = "gpt-6.3-astra"
  const setup = { claimant: "Supplier", respondent: "Client", rounds: 2, issue: "Can we prove acceptance?", focus: "payment",
    facts: "Delivered.", assumptions: "Client may have used it.", evidence: "No signed form.",
    routes: { claimant: model, respondent: model, arbiter: model } }
  const cmd = (input, scope = editor) => runSimulation(pool, scope, "server-secret", { ...input, conversation })
  const start = (changes = {}, revision = 2) => cmd({ action: "start", id: randomUUID(), setup: { ...setup, ...changes }, revision })
  const advance = (run, approval, humanText) => cmd({ action: "advance", id: run.id, version: run.version, approval, humanText })
  const preview = async (run, humanText) => {
    const result = await advance(run, undefined, humanText)
    assert.equal(result.status, "preview")
    return result
  }
  const send = async (run, humanText) => {
    const plan = await preview(run, humanText)
    const next = await advance(run, plan.approval, humanText)
    assert.equal(next.status, "saved")
    return next.simulation
  }
  await allow({ fields: ["question", "document"] })
  assert.equal((await start()).status, "denied")
  await allow()
  process.env.CROSSCLAUSE_DISPUTE_SIMULATION = "0"
  assert.equal((await start()).status, "denied")
  process.env.CROSSCLAUSE_DISPUTE_SIMULATION = "1"
  for (const changes of [{ rounds: 1 }, { rounds: 5 }, { focus: "services" }, { claimant: "client" },
    { human: "arbiter" }, { evidence: null }, { privateMemo: "unapproved" }]) assert.equal((await start(changes)).status, "invalid")
  assert.equal((await start({ routes: { ...setup.routes, claimant: "gpt-6.2-sol" } })).status, "denied")
  const created = await start()
  assert.equal(created.status, "saved")
  const original = created.simulation
  assert.deepEqual((await cmd({ action: "list" }, owner)).simulations, [])
  assert.equal((await cmd({ action: "advance", id: original.id, version: original.version }, owner)).status, "stale")
  const opening = await preview(original)
  assert.deepEqual(opening.calls.map(c => c.role), ["claimant", "respondent"])
  assert.notEqual(opening.calls[0].instructions, opening.calls[1].instructions)
  assert.equal((await advance(original, opening.approval, "forged reply")).status, "invalid")
  await allow({ runPence: 1 })
  assert.equal((await advance(original)).status, "budget")
  await allow()
  assert.equal((await advance(original, opening.approval)).status, "expired")
  assert.equal(calls.length, 0)

  // Two tabs confirm the same run. Neither a second dispatch nor a partial reservation is allowed.
  const plan = await preview(original)
  const results = await Promise.all([advance(original, plan.approval), advance(original, plan.approval)])
  assert.equal(results.filter(r => r.status === "saved").length, 1)
  const partial = results.find(r => r.status === "saved").simulation
  assert.equal(calls.length, 2)
  assert.deepEqual(calls.map(c => c.transcript), [[], []])
  assert.equal(partial.statements.length, 1)
  assert.deepEqual(partial.charges.map(c => c.status), ["settled", "invalid"])
  assert.equal((await advance(original, plan.approval)).status, "stale")

  await save(2, "The fee is due immediately.")
  assert.equal((await start()).status, "stale")
  invalid = undefined
  const retry = await preview(partial)
  assert.equal(retry.calls.length, 1)
  const input = JSON.parse(retry.calls[0].input)
  assert.equal(input.role, "respondent")
  assert.deepEqual(input.transcript, [])
  assert.equal(input.agreement[0].text, wording)
  const first = await send(partial)
  assert.equal(first.statements.length, 2)
  assert.equal(calls.length, 3)
  const second = await send(first)
  assert.equal(second.statements.length, 4)
  for (const payload of calls.slice(-2)) {
    assert.deepEqual(payload.transcript.map(item => item.argument), ["claimant argument 1", "respondent argument 1"])
    assert(!JSON.stringify(payload).includes("gpt-"))
  }
  invalid = "arbiter"
  const failed = await send(second)
  assert.equal(failed.assessment, undefined)
  assert.equal(failed.charges.at(-1).status, "invalid")
  assert.equal(failed.statements.length, 4)
  invalid = undefined
  const complete = await send(failed)
  assert.equal(complete.assessment.reasoning, record.reasoning)
  assert.equal(complete.assessment.amendment, undefined)
  assert.equal(complete.assessment.citations[0].revision, 2)
  assert.equal(calls.at(-1).role, "arbiter")
  assert.equal(calls.at(-1).transcript.length, 4)
  assert.equal((await advance(complete)).status, "stale")
  assert.equal((await readAiPolicy(pool, owner)).spentPence, committedPence(complete))
  assert.deepEqual((await openDocumentConversations(pool, editor)).find(s => s.id === conversation).messages, [])

  await save(3, wording)
  // The remaining monthly balance funds only the first side. No half-funded
  // round, reservation, version change or dispatch may survive the second refusal.
  const limited = (await start({}, 4)).simulation
  const { spentPence } = await readAiPolicy(pool, owner)
  const costs = (await preview(limited)).calls.map(c => c.maxPence)
  const ceiling = costs[0] + costs[1]
  const before = calls.length
  await allow({ runPence: ceiling, monthlyPence: ceiling + spentPence - 1 })
  const limitedPreview = await preview(limited)
  assert.equal((await advance(limited, limitedPreview.approval)).status, "budget")
  assert.equal(calls.length, before)
  assert.equal((await readAiPolicy(pool, owner)).reservedPence, 0)
  assert.equal((await cmd({ action: "list" })).simulations.find(s => s.id === limited.id).version, limited.version)
  await allow()
  const human = (await start({ human: "respondent" }, 4)).simulation
  const myReply = "I received the invoice but reject this sum."
  assert.equal((await advance(human)).status, "invalid")
  const humanPlan = await preview(human, myReply)
  assert.equal(humanPlan.calls.length, 1)
  assert.equal((await advance(human, humanPlan.approval, "different")).status, "expired")
  const next = await send(human, myReply)
  assert.equal(next.statements[1].argument, myReply)
  assert.equal(next.statements[1].model, undefined)
  assert.equal(calls.at(-1).transcript.length, 0)
  const last = await send(next, "The dates are disputed.")
  assert.equal(calls.at(-1).transcript[1].argument, myReply)
  assert.equal(last.charges.length, 2)
  const review = await preview(last)
  const stopped = await cmd({ action: "stop", id: last.id, version: last.version })
  assert.equal(stopped.simulation.stopped, true)
  assert.equal((await advance(last, review.approval)).status, "stale")

  // A grant change during dispatch withholds the result but still settles the billed call.
  const beforeWithdrawal = (await readAiPolicy(pool, owner)).spentPence
  const withdrawn = (await start({ human: "claimant" }, 4)).simulation
  interrupt = () => allow(disabledAiPolicy())
  const revokePlan = await preview(withdrawn, "Consider the invoice.")
  const blocked = await advance(withdrawn, revokePlan.approval, "Consider the invoice.")
  assert.equal(blocked.status, "withheld")
  assert.equal((await readAiPolicy(pool, owner)).reservedPence, 0)
  assert.equal((await cmd({ action: "list" })).status, "denied")
  const receipts = scope => withOrganisationRead(pool, scope, async client =>
    (await client.query("SELECT * FROM crossclause.simulation_receipts($1, $2, $3, $4)",
      [scope.organisationId, scope.projectId, scope.contractId, conversation])).rows)
  assert.deepEqual(await receipts(editor), [])
  await allow()
  assert.deepEqual(await receipts(owner), [])
  interrupt = undefined
  const now = Date.now()
  const clock = mock.method(Date, "now", () => now + 121000)
  try {
    const recovered = (await cmd({ action: "list" })).simulations.find(run => run.id === withdrawn.id)
    const charged = (await readAiPolicy(pool, owner)).spentPence - beforeWithdrawal
    assert(charged > 0 && charged < revokePlan.calls[0].maxPence)
    assert.equal(recovered.charges[0].status, "withheld")
    assert.equal(committedPence(recovered), charged)
    assert.deepEqual(recovered.statements.map(item => item.argument), ["Consider the invoice."])
    assert.equal((await preview(recovered)).committedPence, charged)
    const resumed = await send(recovered)
    assert.equal(resumed.charges[0].pence, charged)
    assert.equal(resumed.statements.length, 2)
    assert.equal((await readAiPolicy(pool, owner)).spentPence - beforeWithdrawal, committedPence(resumed))
  } finally {
    clock.mock.restore()
  }
  assert(await revokeProjectAccess(pool, owner, editor.actorId, member.grantVersion))
  assert.equal((await cmd({ action: "list" })).status, "denied")
} finally {
  transport.mock.restore()
  await pool.end()
}
