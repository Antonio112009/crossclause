// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mock } from "node:test"
import { Pool } from "pg"
import { managePlaybooks } from "../../../src/server/agent-playbooks.ts"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { createOrganisationClient, linkProjectClient, listProjectClientLinks, unlinkProjectClient } from "../../../src/server/clients.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { listOrganisations, withOrganisationRead } from "../../../src/server/organisations.ts"
import { readOrganisationTwoFactor, updateOrganisationTwoFactor } from "../../../src/server/organisation-two-factor.ts"
import { runPlaybookBatch } from "../../../src/server/playbook-batch.ts"
import { readPlaybookRecords } from "../../../src/server/playbook-records.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { issueProjectInvitation, registerProjectInvitee } from "../../../src/server/project-invitations.ts"
import { createProject } from "../../../src/server/projects.ts"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const secret = randomUUID()
const sent = []
let duringCall
const transport = mock.method(globalThis, "fetch", async (url, options) => {
  assert.equal(url, "https://api.openai.com/v1/responses")
  const body = JSON.parse(options.body)
  sent.push(body)
  const text = await duringCall?.() ?? JSON.stringify({ findings: [
    { criterion: 1, verdict: "missing", severity: "medium", reason: "Payment timing is unspecified.",
      next: "Request a payment deadline.", evidence: [] },
  ] })
  return Response.json({ model: body.model, status: "completed", usage: { input_tokens: 85, output_tokens: 30 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text }] }] })
})
try {
  const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const owner = { organisationId, actorId }
  const clientId = randomUUID()
  assert(await createOrganisationClient(pool, owner, clientId, "Customer"))
  const items = []
  async function edit(item, text) {
    const target = { ...owner, ...item }
    const { draft, revision: base } = await readContract(pool, target)
    draft.clauses[draft.order[0]].content = [{ type: "paragraph", content: [{ type: "text", text }] }]
    const result = await saveContract(pool, target, { requestId: randomUUID(), base, draft })
    assert.equal(result.status, "saved")
    item.revision = result.revision
  }
  for (const name of ["Consultancy", "Delivery", "Support"]) {
    const target = { ...owner, projectId: randomUUID(), contractId: randomUUID() }
    assert(await createProject(pool, owner, target.projectId, name))
    assert(await createContract(pool, target, name + " agreement"))
    assert(await linkProjectClient(pool, target, clientId))
    const item = { projectId: target.projectId, contractId: target.contractId }
    await edit(item, name + " starts next month.")
    items.push(item)
  }
  const project = { ...owner, ...items[0] }
  const email = "batch-editor@example.test"
  const invite = await issueProjectInvitation(pool, randomUUID(), project, { id: randomUUID(), email, role: "editor" })
  assert(await registerProjectInvitee(pool, invite.token, { name: "Editor", email, password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD }))
  const member = (await listProjectAccess(pool, project)).find(person => person.email === email)
  const editor = { organisationId, actorId: member.id }
  const criteria = ["Payment terms need a deadline."]
  const book = { id: randomUUID(), version: 1 }
  const input = { name: "Invoice review", goal: "Check due dates.", clientId, contractType: "Supply", criteria,
    role: "supplier", profile: "nonPayment", steps: ["review"], pause: "each",
    rules: [{ name: "Private reminder", mode: "forbidden", phrase: "Keep this local", severity: "high" }] }
  const save = async (who, id, version) => assert.equal((await managePlaybooks(pool, { ...who, ...items[0] }, secret, {
    action: "save", id, version, input,
  })).status, "ok")
  await save(owner, book.id, 0)
  const policy = { enabled: true, provider: "openai", purposes: ["review"], projectIds: items.map(item => item.projectId),
    fields: ["question", "document"], maxBytes: 16_384, retentionDays: 30, monthlyPence: 1000, runPence: 500 }
  let version = 0
  async function configure(overrides = {}) {
    assert(await saveAiPolicy(pool, owner, version++, { ...policy, ...overrides }))
  }
  const run = (options = {}, who = owner, confirmed = true) =>
    runPlaybookBatch(pool, who, secret, { items, playbook: book, locale: "en-GB", ...options }, confirmed)
  const preview = async (options, who) => {
    const result = await run(options, who)
    assert.equal(result.status, "quoted", JSON.stringify(result))
    return result
  }
  const records = () => withOrganisationRead(pool, owner, client => readPlaybookRecords(client, owner, secret))
  assert.equal((await run()).reason, "denied")
  await configure()
  for (const invalid of [[], [...items, items[1]], [{ ...items[0], approval: "altered" }],
    new Array(11).fill(items[0]), [{ ...items[0], revision: 0 }]]) {
    assert.equal((await run({ items: invalid })).reason, "invalid")
  }
  const quote = await preview()
  assert.equal(quote.availablePence, 1000)
  assert.equal(quote.maxPence, quote.quotes.reduce((sum, entry) => sum + entry.maxPence, 0))
  assert(quote.quotes.every(entry => entry.maxPence > 0 && entry.retentionDays === 30 && !("approval" in entry)))
  assert.deepEqual(JSON.parse(quote.quotes[0].input).criteria, criteria)
  for (const text of ["Keep this local", "synthetic-playbook-batch", book.id, clientId]) {
    assert(!JSON.stringify(quote).includes(text))
  }
  const { approval } = quote
  for (const alteration of [{ items: [...items].reverse() }, { items: items.slice(1) }, { locale: "ru" },
    { approval: approval + "a" }]) {
    assert.equal((await run({ approval, ...alteration })).reason, "expired")
  }
  const expired = mock.method(Date, "now", () => Date.parse(quote.expires) + 1)
  try { assert.equal((await run({ approval })).reason, "expired") } finally { expired.mock.restore() }
  assert.equal((await run({ items: [items[0]] }, editor)).reason, "changed")
  const personal = { id: randomUUID(), version: 1 }
  await save(editor, personal.id, 0)
  const editorRequest = { items: [items[0]], playbook: personal }
  const privateQuote = await preview(editorRequest, editor)
  assert(!("availablePence" in privateQuote))
  assert.equal((await run({ ...editorRequest, approval: privateQuote.approval })).status, "blocked")
  assert(await revokeProjectAccess(pool, project, editor.actorId, member.grantVersion))
  assert.equal((await run({ ...editorRequest, approval: privateQuote.approval }, editor)).reason, "denied")
  assert.equal((await readAiPolicy(pool, owner)).reservedPence, 0)

  // Editing a later selection, changing a playbook, or losing a client
  // association must invalidate approval before the first paid dispatch.
  const oldItems = structuredClone(items)
  await edit(items[2], "Revised support terms.")
  assert.equal((await run({ approval, items: oldItems })).status, "blocked")
  assert.equal((await run({ approval })).reason, "expired")
  const next = await preview()
  await save(owner, book.id, 1)
  assert.equal((await run({ approval: next.approval })).reason, "changed")
  book.version++
  const last = { ...owner, ...items[2] }
  const [{ associationId }] = await listProjectClientLinks(pool, last)
  const beforeUnlink = await preview()
  assert(await unlinkProjectClient(pool, last, clientId, randomUUID(), associationId))
  assert.equal((await run({ approval: beforeUnlink.approval })).reason, "changed")
  assert(await linkProjectClient(pool, last, clientId))
  const priced = await preview()
  await configure({ runPence: priced.maxPence - 1 })
  assert.equal((await run()).reason, "budget")
  await configure()
  assert.equal((await run({ approval: priced.approval })).reason, "expired")
  assert.equal(sent.length, 0)
  assert.deepEqual(await records(), [])

  const ready = await preview()
  const accept = () => run({ approval: ready.approval })
  const attempts = await Promise.all([accept(), accept()])
  const winner = attempts.find(entry => entry.status === "finished" && entry.outcomes.every(row => row.status === "assessed"))
  assert(winner)
  assert.deepEqual(winner.outcomes, items.map(() => ({ status: "assessed", pence: 1 })))
  assert.equal((await accept()).reason, "duplicate")
  assert.equal(sent.length, items.length)
  for (const [index, body] of sent.entries()) {
    assert.equal(body.instructions, ready.quotes[index].instructions)
    assert.equal(body.input, ready.quotes[index].input)
  }
  assert.equal((await records()).length, items.length)

  let count = 0
  duringCall = () => ++count === 2 ? "{}" : undefined
  const failed = await run({ approval: (await preview()).approval })
  assert.deepEqual(failed.outcomes, [{ status: "assessed", pence: 1 }, { status: "invalidAnswer", pence: 1 },
    { status: "skipped" }])
  assert.equal((await records()).length, items.length)
  duringCall = () => { throw Error("Interrupted test transport") }
  const interrupted = await run({ approval: (await preview()).approval })
  assert.deepEqual(interrupted.outcomes, [{ status: "uncertain" }, { status: "skipped" }, { status: "skipped" }])
  const ledger = await readAiPolicy(pool, owner)
  assert.equal(ledger.spentPence, 5)
  assert.equal(ledger.reservedPence, ready.quotes[0].maxPence)
  const ceiling = ready.maxPence + ledger.spentPence
  await configure({ monthlyPence: ceiling, runPence: ceiling })
  const refusal = await run()
  assert.equal(refusal.reason, "budget")
  assert.equal(refusal.availablePence, ceiling - ledger.spentPence - ledger.reservedPence)
  assert.equal(sent.length, 6)
  assert.equal((await readAiPolicy(pool, owner)).reservedPence, ledger.reservedPence)

  // A colleague may edit the next agreement while a provider call is in flight.
  // Keep the first success, refuse the stale revision and skip the remainder.
  await configure()
  duringCall = async () => { await edit(items[1], "Delivery terms have changed.") }
  const changed = await run({ approval: (await preview()).approval })
  assert.deepEqual(changed.outcomes, [{ status: "assessed", pence: 1 }, { status: "denied" }, { status: "skipped" }])
  assert.equal(sent.length, 7)

  const initial = await readOrganisationTwoFactor(pool, owner)
  const optional = await updateOrganisationTwoFactor(pool, owner, initial.version, false)
  assert.equal(optional.required, false)
  const unconfirmed = await run({}, owner, false)
  assert.equal(unconfirmed.status, "quoted")
  duringCall = async () => {
    assert((await updateOrganisationTwoFactor(pool, owner, optional.version, true)).required)
  }
  const withdrawn = await run({ approval: unconfirmed.approval }, owner, false)
  assert.deepEqual(withdrawn.outcomes, [{ status: "withheld", pence: 1 }, { status: "skipped" }, { status: "skipped" }])
  assert.equal((await run({}, owner, false)).reason, "denied")
  assert.equal(sent.length, 8)
  assert.deepEqual(await records(), [])
} finally {
  transport.mock.restore()
  await pool.end()
}
