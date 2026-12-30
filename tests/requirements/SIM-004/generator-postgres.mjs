// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { mock } from "node:test"
import { Pool } from "pg"
import { readAiPolicy, saveAiPolicy } from "../../../src/server/ai-policy.ts"
import { readAiUsage } from "../../../src/server/ai-usage.ts"
import { manageCompanyExperience } from "../../../src/server/company-experience.ts"
import { createContract, readContract, saveContract } from "../../../src/server/contracts.ts"
import { runExperienceGenerator } from "../../../src/server/experience-generator.ts"
import { listOrganisations } from "../../../src/server/organisations.ts"
import { listProjectAccess, revokeProjectAccess } from "../../../src/server/project-access.ts"
import { issueProjectInvitation, registerProjectInvitee } from "../../../src/server/project-invitations.ts"
import { createProject } from "../../../src/server/projects.ts"

const pool = new Pool({ connectionString: process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL })
const secret = "synthetic-approval-secret"
const request = {
  description: "Borrowed equipment was kept by the customer after the engagement ended.",
  revision: 2, route: "gpt-6.3-astra", depth: "high",
}
const scenario = {
  title: "Return of loaned assets",
  event: "A customer retains goods after the service ends.",
  risk: "The supplier could lose access to valuable tools.",
  wording: "The customer shall return hired equipment on request.",
  triggers: ["hired equipment", "loaned goods"],
  criteria: [{ question: "Can the supplier demand return?", phrases: ["on request", "upon demand"] }],
}
const calls = []
let reply = scenario
let duringCall
const transport = mock.method(globalThis, "fetch", async (url, options) => {
  calls.push(new Request(url, options))
  if (duringCall) await duringCall()
  if (!reply) throw Error("Simulated delivery failure")
  return Response.json({ model: request.route, status: "completed", usage: { input_tokens: 100, output_tokens: 100 },
    output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: JSON.stringify(reply) }] }] })
})

try {
  const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const owner = { actorId, organisationId, projectId: randomUUID(), contractId: randomUUID() }
  const other = { ...owner, contractId: randomUUID() }
  assert(await createProject(pool, owner, owner.projectId, "Confidential project"))
  const save = async scope => {
    const services = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Private contract wording." }] }] }
    const draft = { order: ["services"], clauses: { services } }
    assert.equal((await saveContract(pool, scope, { requestId: randomUUID(), base: 1, draft })).revision, 2)
  }
  for (const scope of [owner, other]) assert(await createContract(pool, scope, "Private agreement"))
  await save(owner)
  const email = "scenario-author@example.test"
  const invite = await issueProjectInvitation(pool, randomUUID(), owner, { id: randomUUID(), email, role: "editor" })
  assert(await registerProjectInvitee(pool, invite.token, { email, name: "Author", password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD }))
  const member = (await listProjectAccess(pool, owner)).find(item => item.email === email)
  const editor = { ...owner, actorId: member.id }
  const generate = (input = request, approval, scope = editor) => runExperienceGenerator(pool, scope, secret, input, approval)
  const preview = async () => {
    const plan = await generate()
    assert.equal(plan.status, "preview")
    return plan
  }
  let version = 0
  const allow = async (changes = {}) => assert(await saveAiPolicy(pool, owner, version++, {
    enabled: true, provider: "openai", purposes: ["review", "drafting"], fields: ["question"], projectIds: [owner.projectId],
    maxBytes: 8192, retentionDays: 30, monthlyPence: 1000, runPence: 100, ...changes,
  }))
  const denied = { status: "denied" }
  const expired = { status: "expired" }
  assert.deepEqual(await generate(), denied)
  for (const purposes of [["review"], ["drafting"]]) {
    await allow({ purposes })
    assert.deepEqual(await generate(), denied)
  }
  for (const [limits, status] of [[{ retentionDays: 29 }, "retention"], [{ maxBytes: 100 }, "size"], [{ runPence: 0 }, "budget"]]) {
    await allow(limits)
    assert.deepEqual(await generate(), { status })
  }
  await allow()
  for (const flag of ["CROSSCLAUSE_LOCAL_CHAT", "CROSSCLAUSE_EXPERIENCE_GENERATOR"]) {
    process.env[flag] = "true"
    assert.deepEqual(await generate(), denied)
    process.env[flag] = "1"
  }
  for (const changes of [{ note: "private" }, { description: "Ask someone@example.test" }, { description: "Lost £100" },
    { depth: "invalid" }, { revision: 0 }]) assert.deepEqual(await generate({ ...request, ...changes }), { status: "invalid" })
  assert.deepEqual(await generate({ ...request, route: "gpt-6.2-sol" }), denied)
  const old = await generate({ ...request, revision: 1 }, undefined, other)
  assert.equal(old.status, "preview")
  await save(other)
  assert.deepEqual(await generate({ ...request, revision: 1 }, old.approval, other), denied)
  assert.deepEqual(await generate(request, old.approval, other), expired)

  const initial = await preview()
  assert.deepEqual(await generate(request, initial.approval, owner), expired)
  assert.deepEqual(await generate(request, initial.approval, { ...editor, contractId: other.contractId }), expired)
  assert.deepEqual(await generate({ ...request, description: "Late delivery" }, initial.approval), expired)
  assert.deepEqual(await generate({ ...request, depth: "low" }, initial.approval), expired)
  assert.deepEqual(await generate(request, initial.approval + "."), expired)
  const clock = mock.method(Date, "now", () => Number(initial.approval.split(".")[1]) + 300_001)
  try { assert.deepEqual(await generate(request, initial.approval), expired) } finally { clock.mock.restore() }
  await allow({ maxBytes: 8191 })
  assert.deepEqual(await generate(request, initial.approval), expired)
  assert.equal(calls.length, 0)

  const plan = await preview()
  assert.deepEqual(JSON.parse(plan.input), { description: request.description })
  assert.deepEqual([plan.model, plan.depth, plan.origin, plan.retentionDays], [request.route, "high", "https://api.openai.com", 30])
  assert(plan.maxPence > 0)
  const send = () => generate(request, plan.approval)
  const results = await Promise.all([send(), send()])
  assert.deepEqual(results.find(result => result.status === "generated"), { status: "generated", scenario, pence: 1 })
  assert(results.some(result => result.status === "duplicate"))
  assert.deepEqual(await send(), { status: "duplicate" })
  assert.equal(calls.length, 1)
  assert.deepEqual([calls[0].url, calls[0].method, calls[0].redirect], ["https://api.openai.com/v1/responses", "POST", "error"])
  const body = await calls[0].text()
  assert.equal(Buffer.byteLength(body), plan.bytes)
  assert.deepEqual(JSON.parse(body), {
    model: request.route, input: plan.input, instructions: plan.instructions, reasoning: { effort: "high" },
    store: false, tools: [], max_output_tokens: 2048, service_tier: "default",
  })
  for (const privateValue of ["Private contract wording", "synthetic-generator-key", email, ...Object.values(editor)]) {
    assert(!body.includes(privateValue))
  }
  const report = await manageCompanyExperience(pool, owner, { action: "read", revision: 2 })
  assert.deepEqual(report.rules, [])
  assert.equal((await readContract(pool, owner)).revision, 2)

  reply = { ...scenario, note: "Unapproved field" }
  assert.deepEqual(await generate(request, (await preview()).approval), { status: "invalidScenario" })
  assert.equal((await readAiPolicy(pool, owner)).spentPence, 2)
  reply = null
  const lost = await preview()
  assert.deepEqual(await generate(request, lost.approval), { status: "uncertain" })
  assert.deepEqual(await generate(request, lost.approval), { status: "duplicate" })
  assert.equal(calls.length, 3)
  reply = scenario
  duringCall = () => allow({ maxBytes: 8000 })
  assert.deepEqual(await generate(request, (await preview()).approval), { status: "withheld" })
  duringCall = async () => assert(await revokeProjectAccess(pool, owner, editor.actorId, member.grantVersion))
  assert.deepEqual(await generate(request, (await preview()).approval), { status: "withheld" })
  assert.deepEqual(await generate(), denied)
  const usage = await readAiUsage(pool, owner)
  assert.equal(calls.length, 5)
  assert.equal(usage.totals.count, 5)
  assert(usage.runs.every(item => item.purpose === "review"))
  assert.deepEqual([usage.spentPence, usage.reservedPence], [4, lost.maxPence])
  assert(!JSON.stringify(usage).includes(request.description))
} finally {
  transport.mock.restore()
  await pool.end()
}
