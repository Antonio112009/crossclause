// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mock } from "node:test"
import { Pool } from "pg"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { createClauseNote } from "../../../src/server/contract-notes.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listOrganisations, withOrganisationRead } from "../../../src/server/organisations.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { acceptProjectInvitation, issueProjectInvitation, registerProjectInvitee } from "../../../src/server/project-invitations.ts"
import { readProjectLinkMap } from "../../../src/server/project-link-map.ts"
import { createProject, setProjectArchived } from "../../../src/server/projects.ts"
import { readProposalImpact } from "../../../src/server/proposal-impact.ts"
import { runSemanticImpact } from "../../../src/server/semantic-impact.ts"
import { decideSemanticLink, removeSemanticLink } from "../../../src/server/semantic-links.ts"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
const secret = randomUUID()
const quote = "The customer may wait until day twenty to release the access credentials."
const calls = []
let duringRequest
let fabricated = false
const transport = mock.method(globalThis, "fetch", async (_url, options) => {
  const body = JSON.parse(options.body)
  calls.push(body)
  if (duringRequest) await duringRequest()
  const { changes, clauses } = JSON.parse(body.input)
  const findings = [{
    edit: changes.find(row => row.original === "30 days").id,
    target: clauses.find(row => row.text.includes(quote)).key,
    quote: fabricated ? "No credentials are required." : quote,
    reason: "Installation requires the customer's access credentials.",
    effect: "The supplier could be late before the customer has to grant access.",
    check: "Confirm when access starts or adjust the installation deadline.",
  }]
  return Response.json({ status: "completed", model: body.model, usage: { input_tokens: 100, output_tokens: 100 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify({ findings }) }] }] })
})

const text = value => ({ type: "text", text: value })
const reference = target => ({ type: "reference", attrs: { target, relationship: "obligation" } })
async function save(scope, contents, base = 1) {
  const clauses = Object.fromEntries(Object.entries(contents).map(([id, content]) => [id, {
    type: "doc", content: [{ type: "paragraph", content }],
  }]))
  const draft = { order: Object.keys(clauses), clauses }
  assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base, draft })).revision, base + 1)
}

try {
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const owner = { actorId, organisationId }
  const documents = []
  for (const name of ["Master", "Schedule", "Other"]) {
    const scope = { ...owner, projectId: randomUUID(), contractId: randomUUID() }
    assert(await createProject(pool, scope, scope.projectId, "Private project " + name))
    assert(await createContract(pool, scope, "Private agreement " + name))
    documents.push(scope)
  }
  const [master, schedule, other] = documents
  await save(master, {
    services: [text("Install the software within 30 days of signature. Report progress every five days.")],
    acceptance: [text("Inspect the work on the date set by "), reference("services")],
    payment: [text("Invoice on completion of "), reference("acceptance")],
  })
  // Reuse the clause IDs from the master. Only its own direct and indirect references are already covered.
  const terms = {
    services: [text("Notices must be sent by email.")],
    acceptance: [text("Keep all account information secure. ".repeat(45) + quote)],
    payment: [text("Charges exclude VAT.")],
  }
  await save(schedule, terms)
  await save(other, { services: [text("Unselected terms.")] })
  assert(await createClauseNote(pool, schedule, {
    id: randomUUID(), revision: 2, clause: "acceptance", reason: "note", body: "Private concern about delays.",
  }))

  const location = ({ projectId, contractId }) => ({ projectId, contractId, clause: "services", revision: 2 })
  const delivery = { location: location(master), original: "30 days", replacement: "14 days" }
  const notice = { location: location(schedule), original: "by email", replacement: "by post" }
  const request = { locale: "en-GB", edits: [delivery, notice] }
  const run = (input = request, approval, scope = owner) => runSemanticImpact(pool, scope, secret, input, approval)
  const preview = async () => {
    const receipt = await run()
    assert.equal(receipt.status, "preview")
    return receipt
  }
  const send = ({ approval }) => run(request, approval)
  const policy = {
    enabled: true, provider: "openai", purposes: ["review"], fields: ["question", "document"],
    projectIds: documents.map(row => row.projectId), maxBytes: 16384, retentionDays: 30, monthlyPence: 1000, runPence: 100,
    routes: { defaultModel: "gpt-6.3-astra", overrides: { review: "gpt-6.2-sol" }, depths: { review: "medium" } },
  }
  let version = 0
  const grant = async patch => assert(await saveAiPolicy(pool, owner, version++, { ...policy, ...patch }))
  assert.equal((await run()).status, "denied")
  for (const [restriction, status] of [
    [{ fields: ["question"] }, "denied"], [{ projectIds: [master.projectId] }, "denied"],
    [{ runPence: 0 }, "budget"], [{ maxBytes: 128 }, "size"],
  ]) {
    await grant(restriction)
    assert.equal((await run()).status, status)
  }
  await grant()
  assert.equal((await run({ ...request, edits: [delivery] })).status, "noCandidates")
  assert.equal((await run({ ...request, edits: [null] })).status, "invalid")
  for (const edits of [
    [{ ...delivery, original: "days" }, notice],
    [delivery, { ...delivery, original: "within 30 days", replacement: "at once" }, notice],
  ]) assert.equal((await run({ ...request, edits })).status, "ambiguous")

  const initial = await preview()
  assert.deepEqual([initial.provider, initial.model, initial.depth, initial.retentionDays, initial.origin],
    ["OpenAI", "gpt-6.2-sol", "medium", 30, "https://api.openai.com"])
  assert(initial.maxPence > 0 && initial.bytes > 0)
  assert.equal(initial.clauses, 6)
  assert.equal(initial.candidates, 2)
  const { clauses, changes } = JSON.parse(initial.input)
  assert.equal(clauses.length, 6)
  assert.equal(new Set(clauses.map(row => row.key)).size, 6)
  assert.deepEqual(clauses.filter(row => row.candidate).map(row => row.text).sort(),
    [terms.acceptance[0].text, terms.payment[0].text].sort())
  assert.equal(changes.length, 2)
  for (const { original, replacement } of request.edits) {
    const change = changes.find(row => row.original === original)
    assert.equal(change.replacement, replacement)
    assert(clauses.find(row => row.key === change.key).text.includes(original))
  }
  for (const hidden of ["Private", "Unselected terms", actorId, organisationId,
    ...documents.flatMap(row => [row.projectId, row.contractId])]) assert(!initial.input.includes(hidden))

  const altered = { ...request, edits: [delivery, { ...notice, replacement: "by courier" }] }
  assert.equal((await run(altered, initial.approval)).status, "expired")
  assert.equal((await run(request, initial.approval, { ...owner, actorId: randomUUID() })).status, "denied")
  await grant()
  assert.equal((await send(initial)).status, "expired")
  const withdrawn = await preview()
  assert.equal(await setProjectArchived(pool, schedule, 1, true), "saved")
  assert.equal((await send(withdrawn)).status, "denied")
  assert.equal(await setProjectArchived(pool, schedule, 2, false), "saved")
  const stale = await preview()
  await save(schedule, terms, 2)
  assert(["denied", "stale"].includes((await send(stale)).status))
  notice.location.revision = 3
  assert.equal((await send(stale)).status, "expired")
  assert.equal(calls.length, 0)
  assert.equal((await readAiPolicy(pool, owner)).reservedPence, 0)

  const priced = await preview()
  const replies = await Promise.all([send(priced), send(priced)])
  assert.deepEqual(replies.map(row => row.status).sort(), ["analysed", "duplicate"])
  assert.equal(calls.length, 1)
  assert.equal(calls[0].input, priced.input)
  assert.equal(calls[0].instructions, priced.instructions)
  const report = replies.find(row => row.status === "analysed")
  assert.equal(report.pence, 1)
  const [finding] = report.findings
  assert.equal(finding.quote, quote)
  const target = report.passages.find(row => row.key === finding.target)
  assert(target.href.endsWith(schedule.contractId + "?revision=3&clause=acceptance"))
  assert.equal(report.changes.find(row => row.id === finding.edit).replacement, "14 days")

  fabricated = true
  assert.deepEqual(await send(await preview()), { status: "invalidReview", pence: 1 })
  fabricated = false
  duringRequest = () => save(schedule, terms, 3)
  assert.deepEqual(await send(await preview()), { status: "withheld", pence: 1 })
  notice.location.revision = 4
  duringRequest = () => grant({ projectIds: [master.projectId] })
  assert.deepEqual(await send(await preview()), { status: "withheld", pence: 1 })
  duringRequest = undefined
  await grant()
  assert.equal((await send(await preview())).status, "analysed")
  assert.equal(calls.length, 5)
  assert.equal((await readAiPolicy(pool, owner)).spentPence, 5)
  assert.equal((await readContract(pool, master)).revision, 2)
  assert.equal((await readContract(pool, schedule)).revision, 4)

  const suggest = async () => {
    const result = await send(await preview())
    assert.equal(result.status, "analysed")
    return result.findings[0].ticket
  }
  const decide = (ticket, action = "confirm", scope = owner) => decideSemanticLink(pool, scope, secret, ticket, action)
  const scan = (scope = owner) => readProposalImpact(pool, scope, [delivery.location])
  const map = (scope = owner) => readProjectLinkMap(pool, { ...scope, projectId: master.projectId })
  const original = await scan()
  const obsolete = await suggest()
  assert.equal((await decide(obsolete + "x")).status, "invalid")
  assert.equal((await decide(obsolete, "confirm", { ...owner, actorId: randomUUID() })).status, "invalid")
  await save(schedule, terms, 4)
  notice.location.revision = 5
  assert.equal((await decide(obsolete)).status, "stale")
  const revoked = await suggest()
  await grant({ projectIds: [master.projectId] })
  assert.equal((await decide(revoked)).status, "denied")
  await grant()
  assert.deepEqual(await scan(), original)

  const ticket = await suggest()
  const billed = calls.length
  const [first, retry] = await Promise.all([decide(ticket), decide(ticket)])
  assert.equal(first.status, "confirmed")
  assert.deepEqual(first, retry)
  assert.equal((await decide(ticket, "reject")).status, "conflict")
  assert.equal((await preview()).candidates, 1)
  const current = await scan()
  const from = current.locations.findIndex(row => row.contractId === schedule.contractId && row.clause === "acceptance")
  assert(from > 0)
  assert.deepEqual(current.links.filter(edge => edge.semantic), [
    { from, to: 0, types: [], semantic: { id: first.id, changed: false } },
  ])
  assert.equal((await map()).links.find(edge => edge.semantic).semantic.id, first.id)
  assert.equal(await setProjectArchived(pool, schedule, 3, true), "saved")
  assert.deepEqual(await scan(), original)
  assert.equal((await removeSemanticLink(pool, owner, first.id)).status, "denied")
  assert.equal(await setProjectArchived(pool, schedule, 4, false), "saved")
  assert.deepEqual(await scan(), current)
  assert.equal(calls.length, billed)

  const email = "link-editor@example.test"
  const invite = doc => issueProjectInvitation(pool, randomUUID(), doc, { id: randomUUID(), email, role: "editor" })
  assert(await registerProjectInvitee(pool, (await invite(master)).token,
    { email, name: "Editor", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD }))
  const { id } = (await listProjectAccess(pool, master)).find(item => item.email === email)
  const editor = { ...owner, actorId: id }
  const countVisible = scope => withOrganisationRead(pool, scope, async db =>
    (await db.query("SELECT id FROM crossclause.semantic_link")).rowCount)
  assert.equal(await countVisible(editor), 0)
  assert(await acceptProjectInvitation(pool, (await invite(schedule)).token, id))
  assert.equal(await countVisible(editor), 1)
  assert.deepEqual(await scan(editor), current)
  const member = (await listProjectAccess(pool, schedule)).find(row => row.id === id)
  assert(await revokeProjectAccess(pool, schedule, id, member.grantVersion))
  assert.equal(await countVisible(editor), 0)
  assert.deepEqual(await scan(editor), original)
  assert(!JSON.stringify(await map(editor)).includes(schedule.contractId))
  assert.equal((await removeSemanticLink(pool, editor, first.id)).status, "denied")
  assert.equal((await removeSemanticLink(pool, owner, first.id)).status, "removed")
  assert.equal((await decide(ticket)).status, "conflict")
  assert.deepEqual(await scan(), original)
  assert.equal(calls.length, billed)
  const next = await decide(await suggest())
  assert.equal(next.status, "confirmed")
  assert.notEqual(next.id, first.id)
  await save(schedule, { ...terms, acceptance: [text("Amended term.")] }, 5)
  assert.equal((await scan()).links.find(edge => edge.semantic).semantic.changed, true)
  assert.equal((await map()).links.find(edge => edge.semantic).semantic.changed, true)
  await save(schedule, { services: terms.services }, 6)
  assert.deepEqual(await scan(), original)
  assert(!JSON.stringify(await map()).includes(schedule.contractId))
} finally {
  transport.mock.restore()
  await pool.end()
}
