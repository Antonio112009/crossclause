// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mock } from "node:test"
import { Pool } from "pg"
import { saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { readAiUsage } from "../../../src/server/ai-usage.ts"
import { readClauseProposals } from "../../../src/server/clause-proposals.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createClauseNote } from "../../../src/server/contract-notes.ts"
import { proposeNegotiation, readNegotiation, reviewNegotiation } from "../../../src/server/negotiation.ts"
import { listOrganisations } from "../../../src/server/organisations.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { issueProjectInvitation, registerProjectInvitee } from "../../../src/server/project-invitations.ts"
import { createProject } from "../../../src/server/projects.ts"
import { terms, returned, change, omission, advice } from "../NEG-002/advice.mjs"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const calls = []
let onDispatch
let output = { findings: advice }
const transport = mock.method(globalThis, "fetch", async (_url, options) => {
  const body = JSON.parse(options.body)
  calls.push(body)
  if (onDispatch) await onDispatch()
  return Response.json({ model: body.model, status: "completed", usage: { input_tokens: 100, output_tokens: 100 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify(output) }] }] })
})

try {
  const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const owner = { actorId, organisationId, projectId: randomUUID(), contractId: randomUUID() }
  assert(await createProject(pool, owner, owner.projectId, "Private project"))
  assert(await createContract(pool, owner, "Private agreement"))
  const email = "negotiator@example.test"
  const invitation = await issueProjectInvitation(pool, randomUUID(), owner, { id: randomUUID(), email, role: "editor" })
  assert(await registerProjectInvitee(pool, invitation.token, { email, name: "Editor", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD }))
  const member = (await listProjectAccess(pool, owner)).find(item => item.email === email)
  const scope = { ...owner, actorId: member.id }
  const order = ["payment", "services", "termination"]
  const save = async (base, texts) => {
    const clauses = Object.fromEntries(order.map((id, i) => [id, {
      type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: texts[i] }] }],
    }]))
    assert.equal((await saveContract(pool, owner, { requestId: randomUUID(), base, draft: { order, clauses } })).revision, base + 1)
  }
  await save(1, terms)
  const later = "Private intervening change to the cap."
  await save(2, [terms[0], later, terms[2]])
  const note = "Sensitive negotiating limits"
  assert(await createClauseNote(pool, owner, { id: randomUUID(), revision: 3, clause: order[0], reason: "note", body: note }))
  const { base } = await readNegotiation(pool, scope, 2)
  assert.deepEqual(base.clauses.map(item => item.text), terms)
  assert.deepEqual(base.clauses.map(item => item.conflict), [false, true, false])
  assert.equal(base.clauses[1].current, later)
  assert.equal(base.revision, 3)
  assert.equal(await readNegotiation(pool, scope, 4), null)
  assert.equal(await readNegotiation(pool, { ...scope, organisationId: randomUUID() }), null)

  const request = { revision: 3, sent: 2, changes: [change, omission], route: "gpt-6.3-astra", depth: "high",
    role: "supplier", locale: "ru", replyLocale: "en-GB" }
  const call = (patch = {}, approval, actor = scope) => reviewNegotiation(pool, actor, "test-secret", { ...request, ...patch }, approval)
  const grant = { enabled: true, provider: "openai", purposes: ["review", "drafting"], fields: ["question", "document"],
    projectIds: [owner.projectId], maxBytes: 16_384, retentionDays: 30, monthlyPence: 1000, runPence: 100 }
  assert.equal((await call()).status, "denied")
  assert(await saveAiPolicy(pool, owner, 0, { ...grant, purposes: ["review"] }))
  assert.equal((await call()).status, "denied")
  assert(await saveAiPolicy(pool, owner, 1, grant))
  assert.equal((await call({ changes: [{ ...change, clause: "77" }] })).status, "denied")
  const preview = await call()
  assert.equal(preview.status, "preview")
  assert.match(preview.instructions, /Russian/)
  assert.match(preview.instructions, /British English/)
  assert.deepEqual(JSON.parse(preview.input).clauses.map(c => c.text), terms)
  for (const privateText of [later, note, email, actorId, member.id, owner.contractId, owner.projectId]) {
    assert(!preview.input.includes(privateText))
  }
  for (const patch of [{ sent: 3 }, { role: "client" }, { replyLocale: "ru" }, { changes: [omission] },
    { changes: [{ ...change, incoming: "Substituted text." }, omission] }]) {
    assert.equal((await call(patch, preview.approval)).status, "expired")
  }
  assert.equal((await call({}, preview.approval, owner)).status, "expired")
  assert.equal(calls.length, 0)
  const review = await call({}, preview.approval)
  assert.equal(review.status, "reviewed")
  assert.equal(review.findings[0].counter, advice[0].counter)
  assert.equal(calls[0].input, preview.input)
  assert.equal(calls[0].instructions, preview.instructions)
  assert.equal((await call({}, preview.approval)).status, "duplicate")
  assert.equal(calls.length, 1)
  const proposals = async () => (await readClauseProposals(pool, owner, { clause: order[0] })).entries
  assert.deepEqual(await proposals(), [])
  const offer = { id: randomUUID(), sent: 2, revision: 3, clause: "1", source: "Client, round two",
    incoming: returned, replacement: advice[0].counter, reason: advice[0].replyReason }
  const stage = (patch = {}) => proposeNegotiation(pool, scope, { ...offer, ...patch })
  assert.equal((await stage({ clause: "2" })).status, "conflict")
  assert.equal((await stage({ revision: 2 })).status, "conflict")
  assert.equal((await stage({ original: "fabrication" })).status, "invalid")
  const [one, two] = await Promise.all([stage(), stage()])
  assert.equal(one.status, "saved")
  assert.equal(two.number, one.number)
  assert.equal((await stage({ replacement: returned })).status, "conflict")
  const entries = await proposals()
  assert.equal(entries.length, 1)
  assert.equal(entries[0].sources[0].reference, offer.source)
  assert.equal(entries[0].replacement, offer.replacement)
  assert.equal(entries[0].status, "proposed")
  assert(JSON.stringify(entries).includes(returned))
  assert(!JSON.stringify(entries).includes(advice[0].ourRisk))
  assert.equal((await readContract(pool, owner)).revision, 3)

  output = { findings: [advice[0]] }
  assert.equal((await call({}, (await call()).approval)).status, "invalidReview")
  output = { findings: advice }
  const approved = await call()
  onDispatch = () => save(3, terms)
  assert.equal((await call({}, approved.approval)).status, "withheld")
  assert.equal((await stage({ id: randomUUID() })).status, "conflict")
  assert.equal((await call()).status, "denied")
  const fresh = await call({ revision: 4 })
  assert.equal(fresh.status, "preview")
  onDispatch = () => revokeProjectAccess(pool, owner, member.id, member.grantVersion)
  assert.equal((await call({ revision: 4 }, fresh.approval)).status, "withheld")
  assert.equal(await readNegotiation(pool, scope), null)
  assert.notEqual((await stage({ revision: 4 })).status, "saved")
  assert.equal((await call({ revision: 4 })).status, "denied")
  assert.equal(calls.length, 4)
  assert.equal((await readAiUsage(pool, owner)).totals.count, 4)
  process.env.CROSSCLAUSE_NEGOTIATION = "0"
  assert.equal(await readNegotiation(pool, owner), null)
  assert.equal((await call({ revision: 4 }, undefined, owner)).status, "denied")
} finally {
  transport.mock.restore()
  await pool.end()
}
