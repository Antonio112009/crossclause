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
import { historyOpen, historyList, readHistory, recordRound, setRedLines } from "../../../src/server/negotiation-history.ts"
import { assessStrategy } from "../../../src/server/negotiation-strategy.ts"
import { reviewNegotiation } from "../../../src/server/negotiation.ts"
import { confirmed, findings, point } from "./strategy-example.mjs"
import { terms, change, omission } from "../NEG-002/advice.mjs"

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

  const limit = { kind: "payment", value: "30" }
  const rules = [limit, { kind: "custom", value: "Check if the extra funding is available." }]
  const grant = { enabled: true, provider: "openai", purposes: ["review", "drafting"], fields: ["question", "document"],
    projectIds: [owner.projectId], maxBytes: 16_384, retentionDays: 30, monthlyPence: 1000, runPence: 100 }
  const record = { id: randomUUID(), revision: 3, sent: 2, previous: 0, policy: 1, label: "Confidential label",
    party: "Confidential client", date: "2026-11-30", role: "supplier",
    points: [{ ...point, counter: confirmed, agreed: confirmed }, { ...point, change: omission, counter: "Other offer.",
      agreed: "Independent cap.", concession: "both" }], reply: "A confidential previous reply." }
  const request = { revision: 3, sent: 2, previous: 1, policy: 1, points: [point], route: "gpt-6.3-astra", depth: "high",
    role: "supplier", locale: "ru", reply: "We are offering 28 days." }
  const call = (patch = {}, approval, actor = scope) => assessStrategy(pool, actor, "test-secret", { ...request, ...patch }, approval)
  const edit = (policy = 0, patch = rules, actor = owner) => setRedLines(pool, actor, { id: randomUUID(), policy, rules: patch })
  for (const invalid of [[limit, limit], [null], [{ ...limit, value: "-1" }], [{ ...limit, value: "3651" }],
    [{ ...limit, hidden: true }], [{ kind: "custom", value: "" }], Array(13).fill(limit)]) {
    assert.equal((await edit(0, invalid)).status, "invalid")
  }
  assert.equal((await edit(0, rules, scope)).status, "denied")
  assert.equal((await edit()).status, "saved")
  const fabricated = { ...point, change: { ...change, kind: "same" }, position: "", counter: "", reason: "",
    agreed: change.incoming, concession: "none" }
  for (const patch of [{ points: [fabricated] }, { date: "2026-02-29" }, { party: " " }, { notes: "private" }, { points: [null] },
    { points: [point, point] }, { points: [{ ...point, clauseId: "services" }] },
    { points: [{ ...point, change: { ...change, clause: "99" } }] }, { points: [{ ...point, reason: "" }] },
    { points: [{ ...point, position: "accept" }] }, { points: [{ ...point, agreed: " " }] }, { points: Array(129).fill(point) }]) {
    assert.equal((await recordRound(pool, scope, { ...record, ...patch })).status, "invalid")
  }
  assert.deepEqual(await recordRound(pool, scope, record), { status: "saved", number: 1 })
  assert.equal((await historyList(pool, scope)).length, 1)
  const stored = await historyOpen(pool, owner, 1)
  assert.equal(stored.points[0].clauseId, order[0])
  assert.equal(stored.points[1].original, terms[1])
  assert.equal(await historyOpen(pool, owner, -1), null)
  assert.equal(await historyList(pool, owner, 1.5), null)
  assert.equal((await call()).status, "denied")
  assert(await saveAiPolicy(pool, owner, 0, grant))
  assert.equal((await call()).status, "denied")
  assert(await saveAiPolicy(pool, owner, 1, { ...grant, fields: [...grant.fields, "history"] }))
  assert.equal((await call()).status, "denied")
  assert(await saveAiPolicy(pool, owner, 2, { ...grant, fields: [...grant.fields, "negotiation"] }))
  const ordinary = await reviewNegotiation(pool, scope, "test-secret", { revision: 3, sent: 2, changes: [change],
    route: request.route, depth: request.depth, role: request.role, locale: "ru", replyLocale: "en-GB" })
  assert.equal(ordinary.status, "preview")
  for (const secret of [confirmed, rules[1].value, request.reply]) assert(!ordinary.input.includes(secret))
  assert.equal((await call({}, ordinary.approval)).status, "expired")
  for (const invalid of [{ notes: "private" }, { points: [point, point, point, point] }, { points: [] },
    { points: [{ ...point, finding: "sensitive" }] }, { locale: "de" }, { reply: " " }]) {
    assert.equal((await call(invalid)).status, "invalid")
  }
  const preview = await call()
  assert.equal(preview.status, "preview")
  assert(!("data" in preview))
  assert.match(preview.instructions, /Russian/)
  const context = JSON.parse(preview.input)
  assert.equal(context.changes[0].prior[0].agreed, confirmed)
  assert.equal(context.changes[0].prior[0].concession, "us")
  assert.equal(context.rules[1].value, rules[1].value)
  for (const hidden of [record.reply, record.label, record.party, "Other offer.", "Independent cap.", terms[1], later, note,
    email, actorId, member.id, owner.contractId, owner.projectId]) assert(!preview.input.includes(hidden))
  for (const patch of [{ role: "client" }, { locale: "en-GB" }, { reply: "" }, { points: [{ ...point, agreed: "Extra" }] },
    { points: [{ ...point, counter: confirmed }] }]) assert.equal((await call(patch, preview.approval)).status, "expired")
  assert.equal((await call({}, preview.approval, owner)).status, "expired")
  assert.equal(calls.length, 0)
  assert.deepEqual((await call({}, preview.approval)).findings, findings)
  assert.equal(calls[0].input, preview.input)
  assert.equal(calls[0].instructions, preview.instructions)
  assert.equal((await call({}, preview.approval)).status, "duplicate")
  const next = await call()
  assert.equal((await edit(1)).status, "saved")
  assert.equal((await call({}, next.approval)).status, "denied")
  request.policy = 2
  assert.equal((await call({}, next.approval)).status, "expired")
  assert.equal(calls.length, 1)
  output = { findings: findings.slice(0, 1) }
  assert.equal((await call({}, (await call()).approval)).status, "invalidReview")
  output = { findings }
  onDispatch = async () => {
    assert.equal((await recordRound(pool, owner, { ...record, previous: 1, policy: 2, id: randomUUID(),
      points: [point] })).status, "saved")
  }
  assert.equal((await call({}, (await call()).approval)).status, "withheld")
  assert.equal((await call()).status, "denied")
  request.previous = 2
  const latest = JSON.parse((await call()).input).changes[0].prior
  assert.deepEqual(latest.map(item => [item.round, item.agreed, item.concession]), [[2, "", "us"], [1, confirmed, "none"]])
  onDispatch = () => revokeProjectAccess(pool, owner, member.id, member.grantVersion)
  assert.equal((await call({}, (await call()).approval)).status, "withheld")
  assert.equal(calls.length, 4)
  assert.equal((await readAiUsage(pool, owner)).totals.count, 4)
  assert.equal((await readContract(pool, owner)).revision, 3)
  assert.equal(await readHistory(pool, scope), null)
  process.env.CROSSCLAUSE_NEGOTIATION = "0"
  assert.equal(await historyList(pool, owner), null)
  assert.equal((await call({}, undefined, owner)).status, "denied")
} finally {
  transport.mock.restore()
  await pool.end()
}
