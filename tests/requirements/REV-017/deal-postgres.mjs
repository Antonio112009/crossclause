// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mock } from "node:test"
import { Pool } from "pg"
import { saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { readAiUsage } from "../../../src/server/ai-usage.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { createClauseNote } from "../../../src/server/contract-notes.ts"
import { listOrganisations } from "../../../src/server/organisations.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { issueProjectInvitation, registerProjectInvitee } from "../../../src/server/project-invitations.ts"
import { createProject } from "../../../src/server/projects.ts"
import { loadDeal, loadDealVersion, reviewDeal } from "../../../src/server/deal-consistency.ts"
import { recordRound, setRedLines } from "../../../src/server/negotiation-history.ts"
import { findings } from "./deal-fixture.mjs"
import { agreed, draft, old, revise, setupDeal } from "./deal-example.mjs"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const calls = []
let onDispatch
let output = { findings }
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
  const { earlier, round, sources } = await setupDeal(pool, owner)
  const note = "Private counsel note"
  assert(await createClauseNote(pool, owner, { id: randomUUID(), revision: 2, clause: "payment", reason: "note", body: note }))
  const limit = "Private company instruction"
  assert.equal((await setRedLines(pool, owner, { id: randomUUID(), policy: 0, rules: [{ kind: "custom", value: limit }] })).status, "saved")
  const grant = { enabled: true, provider: "openai", purposes: ["review"], fields: ["question", "document", "deal"],
    projectIds: [owner.projectId], maxBytes: 16_384, retentionDays: 30, monthlyPence: 1000, runPence: 100 }
  const request = { revision: 2, route: "gpt-6.3-astra", depth: "high", locale: "ru", sources }
  const call = (patch = {}, approval, actor = scope) => reviewDeal(pool, actor, "test-secret", { ...request, ...patch }, approval)
  const [proposal, , record, term] = sources
  const initial = await loadDeal(pool, scope)
  assert.equal(initial.terms[0].agreed, agreed)
  assert.equal((await loadDealVersion(pool, scope, earlier.contractId, 2)).clauses[1].text, old[1])
  assert.equal((await call()).status, "denied")
  assert(await saveAiPolicy(pool, owner, 0, { ...grant, fields: ["question", "document", "negotiation", "history"] }))
  assert.equal((await call()).status, "denied")
  assert(await saveAiPolicy(pool, owner, 1, { ...grant, purposes: ["drafting"] }))
  assert.equal((await call()).status, "denied")
  assert(await saveAiPolicy(pool, owner, 2, { ...grant, runPence: 0 }))
  assert.equal((await call()).status, "budget")
  assert(await saveAiPolicy(pool, owner, 3, grant))
  for (const invalid of [[], [null], Array(7).fill(proposal), [{ ...proposal, label: "private" }], [{ ...proposal, author: email }],
    [{ ...proposal, priority: "first" }], [{ ...proposal, text: " " }], [{ ...proposal, text: "a".repeat(120001) }],
    [{ ...proposal, text: "nul\0" }], [{ ...term, standing: "proposed" }], [{ ...term, text: "forged" }],
    [{ ...record, text: "invented" }], [{ ...record, clause: "" }], [{ ...record, revision: -1 }]]) {
    assert.equal((await call({ sources: invalid })).status, "invalid")
  }
  for (const invalid of [{ ...term, clauseId: "termination" }, { ...term, latest: 2 }, { ...record, id: randomUUID() },
    { ...record, id: owner.contractId }, { ...record, head: 3 }, { ...record, clause: "99" }]) {
    assert.equal((await call({ sources: [invalid] })).status, "denied")
  }
  const preview = await call()
  assert.equal(preview.status, "preview")
  assert(!("data" in preview))
  assert.match(preview.instructions, /Russian/)
  const payload = JSON.parse(preview.input)
  assert.deepEqual(payload.clauses.map(item => item.text), draft)
  assert.equal(payload.sources[2].text, "2. Delivery\n" + old[1])
  assert.equal(payload.sources[3].text, agreed)
  assert.equal(payload.sources[1].standing, "unknown")
  for (const hidden of [actorId, member.id, email, note, limit, round.reply, round.label, round.party, round.points[0].reason,
    round.points[0].change.incoming, earlier.contractId, owner.contractId, old[0], old[2], "Private agreement"]) {
    assert(!preview.input.includes(hidden))
  }
  assert.equal((await call({ sources: [{ ...proposal, text: "x".repeat(20_000) }] })).status, "size")
  const sibling = { ...owner, contractId: randomUUID() }
  assert(await createContract(pool, sibling, "Duplicate text"))
  await revise(pool, sibling, 1, old)
  for (const patch of [{ locale: "en-GB" }, { sources: sources.toReversed() }, { sources: [proposal] },
    { sources: sources.with(0, { ...proposal, text: "Changing the amount" }) },
    { sources: sources.with(0, { ...proposal, priority: "contract" }) },
    { sources: sources.with(1, { ...sources[1], standing: "agreed" }) },
    { sources: sources.with(2, { ...record, id: sibling.contractId }) }]) {
    assert.equal((await call(patch, preview.approval)).status, "expired")
  }
  assert.equal((await call({}, preview.approval, owner)).status, "expired")
  assert.equal(calls.length, 0)
  assert.deepEqual((await call({}, preview.approval)).findings, findings)
  assert.equal(calls[0].input, preview.input)
  assert.equal(calls[0].instructions, preview.instructions)
  assert.equal((await call({}, preview.approval)).status, "duplicate")
  assert.equal(calls.length, 1)
  output = { findings: findings.slice(1) }
  assert.equal((await call({}, (await call()).approval)).status, "invalidReview")
  output = { findings }
  const before = await call()
  assert.equal((await recordRound(pool, owner, { ...round, id: randomUUID(), previous: 1, policy: 1 })).status, "saved")
  assert.equal((await call({}, before.approval)).status, "denied")
  sources[3] = { ...term, latest: 2, number: 2 }
  assert.equal((await call({}, before.approval)).status, "expired")
  assert.equal(calls.length, 2)
  onDispatch = () => revise(pool, earlier, 2, [old[0], "New delivery date.", old[2]])
  assert.equal((await call({}, (await call()).approval)).status, "withheld")
  assert.equal((await call()).status, "denied")
  sources[2] = { ...record, head: 3 }
  onDispatch = () => revise(pool, owner, 2, [draft[0], draft[1], "The customer may cancel."])
  assert.equal((await call({}, (await call()).approval)).status, "withheld")
  request.revision = 3
  onDispatch = () => revokeProjectAccess(pool, owner, member.id, member.grantVersion)
  assert.equal((await call({}, (await call()).approval)).status, "withheld")
  assert.equal(await loadDeal(pool, scope), null)
  assert.equal(await loadDealVersion(pool, scope, earlier.contractId, 2), null)
  assert.equal(calls.length, 5)
  assert.equal((await readAiUsage(pool, owner)).totals.count, 5)
  assert.equal((await readContract(pool, owner)).revision, 3)
  process.env.CROSSCLAUSE_DEAL_CONSISTENCY = "0"
  assert.equal(await loadDeal(pool, owner), null)
  assert.equal((await call({}, undefined, owner)).status, "denied")
} finally {
  transport.mock.restore()
  await pool.end()
}
