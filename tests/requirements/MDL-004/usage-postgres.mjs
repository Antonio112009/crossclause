// SPDX-License-Identifier: AGPL-3.0-only
import assert from "node:assert/strict"
import { randomUUID } from "node:crypto"
import { Pool } from "pg"
import { disabledAiPolicy } from "../../../src/lib/ai-policy.ts"
import { readAiPolicy, reserveAiRun, saveAiPolicy, settleAiRun } from "../../../src/server/ai-policy.ts"
import { readAiUsage, usagePageSize } from "../../../src/server/ai-usage.ts"
import { changeContractDraftingBrief, createContract } from "../../../src/server/contracts.ts"
import { modelCatalogue } from "../../../src/server/model-catalogue.ts"
import { createOrganisation, listOrganisations } from "../../../src/server/organisations.ts"
import { listProjectAccess } from "../../../src/server/project-access.ts"
import { issueProjectInvitation, registerProjectInvitee } from "../../../src/server/project-invitations.ts"
import { createProject } from "../../../src/server/projects.ts"

const fixture = new URL(process.env.CROSSCLAUSE_FIXTURE_APP_DATABASE_URL)
assert.equal(fixture.hostname, "127.0.0.1")
assert.equal(fixture.username, "crossclause_app")
const pool = new Pool({ connectionString: fixture.href })
// Only the disposable fixture operator can shift timestamps or purge a test project.
fixture.username = "postgres"
fixture.password = "crossclause-synthetic-tests"
const admin = new Pool({ connectionString: fixture.href })

try {
  const actorId = process.env.CROSSCLAUSE_FIXTURE_ACTOR_ID
  const [{ id: organisationId }] = await listOrganisations(pool, actorId)
  const owner = { actorId, organisationId }
  const first = { ...owner, projectId: randomUUID(), contractId: randomUUID() }
  const second = { ...owner, projectId: randomUUID(), contractId: randomUUID() }
  const other = { ...first, organisationId: randomUUID() }
  assert(await createOrganisation(pool, other, "Another organisation"))
  for (const [scope, name] of [[first, "Supply"], [second, "Design"], [other, "Unrelated"]]) {
    assert(await createProject(pool, scope, scope.projectId, name))
    assert(await createContract(pool, scope, name + " agreement"))
  }
  assert.equal((await changeContractDraftingBrief(pool, first, {
    requestId: randomUUID(), base: 1, brief: { agreedTerms: "Private terms" },
  })).status, "saved")
  const email = "editor@example.test"
  const invite = await issueProjectInvitation(pool, randomUUID(), first, { id: randomUUID(), email, role: "editor" })
  assert(await registerProjectInvitee(pool, invite.token, {
    name: "Editor", email, password: process.env.CROSSCLAUSE_FIXTURE_PASSWORD,
  }))
  const editor = { ...first, actorId: (await listProjectAccess(pool, first)).find(member => member.email === email).id }
  const usage = query => readAiUsage(pool, owner, query)
  assert.equal((await usage()).totals.count, 0)
  for (const invalid of [{ month: "2026-13" }, { project: "x" }, { contract: ["x"] }, { purpose: "other" },
    { model: "other" }, { model: "x?".repeat(70) }, { model: ["example"] }, { status: "unknown" },
    { page: "1e4" }, { page: 0 }]) assert.equal(await usage(invalid), null)
  const grant = {
    ...disabledAiPolicy(), enabled: true, provider: "openai", purposes: ["chat", "review"],
    fields: ["question"], projectIds: [first.projectId, second.projectId], monthlyPence: 500, runPence: 40, retentionDays: 30,
  }
  assert(await saveAiPolicy(pool, owner, 0, grant))
  const sol = "gpt-6.2-sol"
  const astra = "gpt-6.3-astra"
  async function reserve(scope, model, maxPence = 40) {
    const id = randomUUID()
    assert.equal(await reserveAiRun(pool, scope, {
      id, version: 1, purpose: model === astra ? "review" : "chat", provider: "openai", maxPence,
      fields: ["question"], bytes: 500, retentionDays: 30,
      details: model && { contractId: scope.contractId, model, pencePerDollar: 83 },
    }), "reserved")
    return id
  }
  const chat = await reserve(editor, sol)
  const receipt = { model: sol, inputTokens: 100, outputTokens: 13, cachedTokens: 0 }
  assert(await settleAiRun(pool, editor, chat, 2, receipt))
  assert(await settleAiRun(pool, editor, chat, 2, receipt))
  assert.equal(await settleAiRun(pool, editor, chat, 2, { ...receipt, cachedTokens: 1 }), false)
  const review = await reserve(second, astra)
  assert(await settleAiRun(pool, second, review, 9, { model: astra, inputTokens: 300, outputTokens: 27, cachedTokens: 70 }))
  assert(await settleAiRun(pool, first, await reserve(first, sol), 4, { ...receipt, cachedTokens: null }))
  const old = await reserve(first)
  assert(await settleAiRun(pool, first, old, 7))
  const pending = await reserve(second, astra)
  const report = await usage()
  const state = await readAiPolicy(pool, owner)
  assert.deepEqual([report.spentPence, report.reservedPence], [state.spentPence, state.reservedPence])
  assert.deepEqual([report.monthlyPence, report.remainingPence], [500, 438])
  assert.deepEqual(report.totals, {
    count: 5, spentPence: 22, reservedPence: 40, outstanding: 1,
    inputTokens: 500, outputTokens: 53, cachedTokens: 70, missingTokens: 2, missingCache: 3,
  })
  assert.deepEqual(report.byModel.map(row => [row.model, row.count, row.spentPence]), [[sol, 2, 6], [astra, 2, 9], [null, 1, 7]])
  assert.deepEqual(report.models, [sol, astra, "unknown"])
  assert.deepEqual(report.byPurpose.map(row => [row.purpose, row.count, row.reservedPence]), [["chat", 3, 0], ["review", 2, 40]])
  assert.doesNotMatch(JSON.stringify(report), /Unrelated|Private terms|editor@example/)
  assert.equal(await readAiUsage(pool, editor), null)
  assert.equal(await readAiUsage(pool, { ...owner, actorId: randomUUID() }), null)
  assert.equal((await readAiUsage(pool, other)).totals.count, 0)
  assert.equal((await usage({ project: first.projectId })).totals.count, 3)
  assert.equal((await usage({ contract: second.contractId })).totals.count, 2)
  const legacy = (await usage({ model: "unknown" })).runs[0]
  assert.equal(legacy.requestId, old)
  assert.deepEqual([legacy.routeId, legacy.reasoningDepth, legacy.providerLabel], [null, null, null])
  assert.equal((await usage({ purpose: "chat" })).totals.spentPence, 13)
  const unknown = await usage({ status: "reserved" })
  assert.equal(unknown.runs[0].requestId, pending)
  assert.equal(unknown.runs[0].spentPence, null)
  assert.equal(unknown.totals.inputTokens, null)
  assert.equal(unknown.remainingPence, 438)
  const filtered = await usage({ status: "settled", model: astra })
  assert.equal(filtered.totals.count, 1)
  assert.deepEqual(filtered.runs[0], {
    requestId: review, reservedAt: filtered.runs[0].reservedAt, provider: "openai", purpose: "review", status: "settled",
    providerLabel: "OpenAI", routeId: astra, reasoningDepth: "auto",
    projectId: second.projectId, contractId: second.contractId, projectName: "Design", title: "Design agreement",
    requestedModel: astra, returnedModel: astra, bytes: 500, maxPence: 40, spentPence: 9, pencePerDollar: 83,
    inputTokens: 300, outputTokens: 27, cachedTokens: 70,
  })

  for (let i = 0; i < usagePageSize; i++) assert(await settleAiRun(pool, first, await reserve(first, undefined, 0), 0))
  const pages = await Promise.all([usage({ page: "1" }), usage({ page: 2 })])
  assert.deepEqual(pages.map(result => result.runs.length), [usagePageSize, 5])
  assert.deepEqual(pages[0].totals, pages[1].totals)
  assert.equal(new Set(pages.flatMap(result => result.runs.map(item => item.requestId))).size, usagePageSize + 5)
  await admin.query(`UPDATE crossclause.ai_budget_reservation SET reserved_at =
      CASE WHEN request_id = $2 THEN '2020-02-29 23:59:59+00'::timestamptz ELSE '2020-03-01 00:00:00+00'::timestamptz END
    WHERE organisation_id = $1 AND request_id IN ($2, $3)`, [organisationId, old, chat])
  assert.equal((await usage({ month: "2020-02" })).totals.spentPence, 7)
  assert.equal((await usage({ month: "2020-03" })).totals.spentPence, 2)
  assert.equal((await usage({ month: "2020-04" })).totals.count, 0)

  assert(await saveAiPolicy(pool, owner, 1, disabledAiPolicy()))
  const withdrawn = await usage({ model: astra })
  assert.deepEqual([withdrawn.monthlyPence, withdrawn.remainingPence, withdrawn.spentPence, withdrawn.reservedPence], [0, 0, 13, 40])
  const removed = await admin.query(`SELECT crossclause.purge_project_data(organisation_id, project_id, created_at) AS done
    FROM crossclause.project WHERE organisation_id = $1 AND project_id = $2`, [organisationId, second.projectId])
  assert.equal(removed.rows[0].done, true)
  assert(await createProject(pool, second, second.projectId, "New project"))
  assert(await createContract(pool, second, "New agreement"))
  const retained = await usage({ model: astra })
  assert.deepEqual(retained.totals, withdrawn.totals)
  assert.equal(retained.runs.length, 2)
  for (const run of retained.runs) {
    assert.deepEqual([run.projectId, run.projectName, run.contractId, run.title], [null, null, null, null])
  }
  assert.equal((await usage({ project: second.projectId })).totals.count, 0)
  assert.equal((await usage({ contract: second.contractId })).totals.count, 0)

  // A model ID can occur at more than one provider. The ledger survives catalogue changes.
  const model = "local/team:9+q4-beta"
  process.env.CROSSCLAUSE_CHAT_MODELS = JSON.stringify(["Alpha", "Beta"].map(provider => ({
    provider, model, endpoint: `https://${provider.toLowerCase()}.example.test/chat/completions`,
    keyRef: "CROSSCLAUSE_CHAT_KEY_FIXTURE", reasoning: true, retentionDays: 0, inputCents: 10, outputCents: 20,
  })))
  const choices = modelCatalogue().filter(item => item.model === model)
  assert.equal(choices.length, 2)
  assert(await saveAiPolicy(pool, other, 0, {
    ...grant, projectIds: [other.projectId], provider: "compatible",
    routes: { defaultModel: choices[0].id, overrides: {}, choices: choices.map(item => item.id) },
  }))
  for (const { id: route, provider } of choices) {
    const id = randomUUID()
    const depth = provider === "Alpha" ? "high" : "medium"
    assert.equal(await reserveAiRun(pool, other, {
      id, version: 1, purpose: "chat", provider: "compatible", maxPence: 20,
      fields: ["question"], bytes: 500, retentionDays: 0,
      details: { contractId: other.contractId, model, pencePerDollar: 83, route, providerLabel: provider, depth },
    }), "reserved")
    assert(await settleAiRun(pool, other, id, 2, { ...receipt, model }))
  }
  delete process.env.CROSSCLAUSE_CHAT_MODELS
  const mixed = await readAiUsage(pool, other, { model })
  assert.deepEqual(mixed.models, [model])
  assert.deepEqual(mixed.byModel.map(row => [row.providerLabel, row.model, row.spentPence]),
    [["Alpha", model, 2], ["Beta", model, 2]])
  assert.deepEqual(mixed.byPurpose.map(row => [row.purpose, row.spentPence]), [["chat", 4]])
  assert.deepEqual(mixed.runs.map(row => [row.providerLabel, row.reasoningDepth]).sort(),
    [["Alpha", "high"], ["Beta", "medium"]])
  assert.doesNotMatch(JSON.stringify(mixed), /example\.test|CROSSCLAUSE_CHAT_KEY/)
  assert.equal(await usage({ model }), null)
  const past = await readAiUsage(pool, other, { month: "2020-04", model })
  assert.equal(past.totals.count, 0)
  assert.deepEqual(past.models, [model])
} finally {
  await Promise.all([pool.end(), admin.end()])
}
