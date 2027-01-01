// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mock } from "node:test"
import { Pool } from "pg"
import { modelFor } from "../../../src/lib/model-chat.ts"
import { managePlaybooks } from "../../../src/server/agent-playbooks.ts"
import { saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { createOrganisationClient, linkProjectClient, listProjectClientLinks, unlinkProjectClient } from "../../../src/server/clients.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listOrganisations, withOrganisationRead, withOrganisationWrite } from "../../../src/server/organisations.ts"
import { runPlaybookIntelligence } from "../../../src/server/playbook-intelligence.ts"
import { readPlaybookRecords } from "../../../src/server/playbook-records.ts"
import { decidePlaybookRepair, runPlaybookRepair } from "../../../src/server/playbook-repair.ts"
import { managePlaybookWatch, processPlaybookWatch } from "../../../src/server/playbook-watch.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { issueProjectInvitation, registerProjectInvitee } from "../../../src/server/project-invitations.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"

// Drive only the explicit test worker against this fixture's model.
assert.equal(process.env.CROSSCLAUSE_LOCAL_CHAT, "0")
process.env.CROSSCLAUSE_LOCAL_CHAT = "1"
const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const secret = randomUUID()
const term = "Invoices must be paid within 30 days of receipt."
const missing = { findings: [{ criterion: 1, verdict: "missing", severity: "high", evidence: [],
  reason: "No qualifying payment period was found.", next: "Ask for a shorter payment period." }] }
const offer = { summary: "Reconcile the invoice deadline.", edits: [
  { clause: "1", criteria: [1], original: "30 days", replacement: "14 days",
    reason: "The customer has too long to pay.", expectedEffect: "The supplier receives payment earlier." },
] }
let answer = missing
let calls = 0
let duringCall
const transport = mock.method(globalThis, "fetch", async (url, options) => {
  assert.equal(url, "https://api.openai.com/v1/responses")
  calls++
  if (duringCall) await duringCall()
  return Response.json({ model: JSON.parse(options.body).model, status: "completed", usage: { input_tokens: 85, output_tokens: 30 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify(answer) }] }] })
})
try {
  const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const owner = { actorId, organisationId, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, owner, owner.projectId, "Maintenance"))
  assert(await createContract(pool, owner, "Terms"))
  const email = "records-editor@example.test"
  const invite = await issueProjectInvitation(pool, randomUUID(), owner, { id: randomUUID(), email, role: "editor" })
  assert(await registerProjectInvitee(pool, invite.token, { name: "Reviewer", email, password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD }))
  const member = (await listProjectAccess(pool, owner)).find(person => person.email === email)
  const editor = { ...owner, actorId: member.id }
  const clientId = randomUUID()
  assert(await createOrganisationClient(pool, owner, clientId, "Counterparty"))
  assert(await linkProjectClient(pool, owner, clientId))
  const policy = { enabled: true, provider: "openai", purposes: ["review", "drafting"], projectIds: [owner.projectId],
    fields: ["question", "document"], maxBytes: 16_384, retentionDays: 30, monthlyPence: 1000, runPence: 500 }
  assert(await saveAiPolicy(pool, owner, 0, policy))
  const playbook = { id: randomUUID(), version: 1 }
  const input = { name: "Invoice requirements", goal: "Check deadlines.", clientId, contractType: "Service",
    role: "supplier", profile: "nonPayment", steps: ["review"], pause: "each", rules: [],
    criteria: ["Invoices must be payable within 14 days."] }
  const book = version => managePlaybooks(pool, editor, secret, { action: "save", id: playbook.id, version, input })
  assert.equal((await book(0)).status, "ok")
  const request = { locale: "en-GB", route: modelFor("review"), depth: "auto", playbook, revision: 1 }
  const edit = async () => {
    const { draft, revision: base } = await readContract(pool, owner)
    draft.clauses[draft.order[0]].content = [{ type: "paragraph", content: [{ type: "text", text: term + " Delivery " + base }] }]
    const result = await saveContract(pool, owner, { requestId: randomUUID(), base, draft })
    assert.equal(result.status, "saved")
    request.revision = result.revision
  }
  const records = (scope = editor, key = secret, target) =>
    withOrganisationRead(pool, scope, client => readPlaybookRecords(client, scope, key, target))
  const slots = async () => {
    const [row] = await records()
    return [row?.previous?.revision, row?.latest?.revision]
  }
  const check = async (value = missing) => {
    answer = value
    const dispatch = approval => runPlaybookIntelligence(pool, editor, secret, { action: "assess", ...request }, approval)
    const quote = await dispatch()
    assert.equal(quote.status, "preview")
    return dispatch(quote.approval)
  }
  const propose = async () => {
    answer = offer
    const dispatch = approval => runPlaybookRepair(pool, editor, secret, { ...request, criteria: [1] }, approval)
    const quote = await dispatch()
    assert.equal(quote.status, "preview")
    const response = await dispatch(quote.approval)
    assert.equal(response.status, "proposed")
    return response
  }
  const reject = ticket => decidePlaybookRepair(pool, editor, secret, { action: "reject", ticket, reason: "Discuss payment terms." })
  const target = { projectId: owner.projectId, contractId: owner.contractId, playbook }
  await edit()
  assert.equal((await check()).status, "assessed")
  assert.deepEqual(await slots(), [undefined, 2])
  assert.deepEqual(await records(owner), [])
  assert.deepEqual(await records(editor, randomUUID()), [])
  assert.deepEqual(await records(editor, secret, { ...target, contractId: randomUUID() }), [])
  const previous = (await records())[0]
  assert.equal((await check({})).status, "invalidAnswer")
  assert.deepEqual((await records())[0], previous)

  const watch = command => managePlaybookWatch(pool, editor, secret, true, command)
  const sample = await watch({ action: "preview", version: 0, runs: 1, runPence: 500,
    request: { action: "assess", ...request } })
  assert.equal(sample.status, "preview")
  assert.equal((await watch({ action: "enable", ticket: sample.ticket })).status, "ok")
  await edit()
  await withOrganisationWrite(pool, editor, client => client.query("UPDATE crossclause.playbook_watch SET due_at = clock_timestamp()"))
  answer = missing
  assert(await processPlaybookWatch(pool, secret))
  assert.deepEqual(await slots(), [2, 3])
  const refreshed = structuredClone(missing)
  refreshed.findings[0].severity = "medium"
  assert.equal((await check(refreshed)).status, "assessed")
  assert.deepEqual(await slots(), [2, 3])
  const [updated] = await records(editor, secret, target)
  assert.deepEqual(updated.previous, previous.latest)
  assert.deepEqual(updated.latest.findings, refreshed.findings)

  const initial = await propose()
  const next = await propose()
  const paid = calls
  assert.equal((await reject(initial.ticket)).status, "stale")
  const [review] = await records()
  assert.deepEqual(review.pending.proposal, next)
  const raw = await withOrganisationRead(pool, editor, client => client.query(
    "SELECT latest, previous, pending FROM crossclause.playbook_record"))
  for (const bytes of Object.values(raw.rows[0])) {
    for (const value of [missing.findings[0].reason, offer.summary, term, next.ticket]) assert(!bytes.includes(value))
  }
  const clock = mock.method(Date, "now", () => review.pending.expires + 1)
  try { assert.equal((await records())[0].pending, undefined) } finally { clock.mock.restore() }
  assert.equal((await reject(next.ticket)).status, "saved")
  assert.equal((await records())[0].pending, undefined)
  assert.equal(calls, paid)
  const pending = await propose()
  assert.equal((await reject(next.ticket)).status, "saved")
  assert.equal((await records())[0].pending.proposal.ticket, pending.ticket)
  await edit()
  assert.equal((await records())[0].pending, undefined)
  assert.equal((await reject(pending.ticket)).status, "stale")
  assert.equal((await check()).status, "assessed")
  assert.deepEqual(await slots(), [3, 4])

  // Withdrawing and restoring the link cannot revive an old approval or
  // repopulate the dashboard from a call that was already in flight.
  const relink = async () => {
    const [{ associationId }] = await listProjectClientLinks(pool, owner)
    assert(await unlinkProjectClient(pool, owner, clientId, randomUUID(), associationId))
    assert(await linkProjectClient(pool, owner, clientId))
  }
  const preview = await runPlaybookIntelligence(pool, editor, secret, { action: "assess", ...request })
  assert.equal(preview.status, "preview")
  const count = calls
  await relink()
  const old = await runPlaybookIntelligence(pool, editor, secret, { action: "assess", ...request }, preview.approval)
  assert.equal(old.status, "expired")
  assert.equal(calls, count)
  assert.deepEqual(await records(), [])
  duringCall = relink
  assert.deepEqual(await check(), { status: "withheld", pence: 1 })
  duringCall = undefined
  assert.deepEqual(await records(), [])
  assert.equal((await check()).status, "assessed")
  assert.equal((await book(1)).status, "ok")
  playbook.version++
  assert.deepEqual(await records(), [])
  assert.equal((await check()).status, "assessed")
  assert(await saveAiPolicy(pool, owner, 1, policy))
  assert.deepEqual(await records(), [])
  assert.equal((await check()).status, "assessed")
  assert.equal(await setProjectArchived(pool, owner, 1, true), "saved")
  assert.equal(await setProjectArchived(pool, owner, 2, false), "saved")
  assert.deepEqual(await records(), [])
  assert.equal((await check()).status, "assessed")
  assert(await revokeProjectAccess(pool, owner, member.id, member.grantVersion))
  assert.deepEqual(await records(), [])
} finally {
  transport.mock.restore()
  await pool.end()
}
