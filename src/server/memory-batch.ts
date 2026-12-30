// SPDX-License-Identifier: AGPL-3.0-only
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto"
import type { Pool, PoolClient } from "pg"
import { passageChange, type TestComparison, type TestRef } from "../lib/contract-tests.ts"
import type { BatchIssue, BatchItem, BatchOutcome, BatchRequest, BatchResponse, QuotedTest } from "../lib/memory-dashboard.ts"
import { depthFor, modelFor } from "../lib/model-chat.ts"
import { exact } from "./agent-suggestions.ts"
import { readProjectAiPolicy } from "./ai-policy.ts"
import type { ContractScope } from "./contracts.ts"
import { lockHistory } from "./contract-test-history.ts"
import { recordResult } from "./contract-test-tracking.ts"
import { compareContractTest, reviewContractTest } from "./contract-tests.ts"
import { modelConnection } from "./model-catalogue.ts"
import { validRevision } from "./negotiation-assessment.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite, type OrganisationScope } from "./organisations.ts"

type Plan = {
  quote: QuotedTest
  binding: string
  run: () => Promise<BatchOutcome>
  stillCurrent?: () => Promise<boolean>
}
type Blocked = Extract<BatchResponse, { status: "blocked" }>
const blocked = (reason: BatchIssue): Blocked => ({ status: "blocked", reason })
const uuid = (value: unknown) => typeof value === "string" && validUuid(value)
const lifetime = 300_000

function validBatch(request: BatchRequest) {
  const keys = ["mode", "locale", "items"]
  if (!exact(request, request?.approval === undefined ? keys : [...keys, "approval"]) ||
      (request.mode !== "ai" && request.mode !== "local") || (request.locale !== "en-GB" && request.locale !== "ru") ||
      !Array.isArray(request.items) || request.items.length < 1 || request.items.length > 10) return false
  const seen = new Set<string>()
  for (const item of request.items) {
    if (!exact(item, ["projectId", "contractId", "test", "revision"]) || !validRevision(item.revision) ||
        !uuid(item.projectId) || !uuid(item.contractId) || !exact(item.test, ["id", "version"]) ||
        !uuid(item.test.id) || !validRevision(item.test.version)) return false
    const id = item.test.id.toLowerCase()
    if (seen.has(id)) return false
    seen.add(id)
  }
  return true
}

function revisions(comparison: TestComparison): QuotedTest["revisions"] {
  const result: QuotedTest["revisions"] = []
  for (const side of ["before", "after"] as const) {
    const documents = new Set<string>()
    for (const { contract, revision, href } of comparison[side]) {
      const agreement = href.split("?")[0]
      if (documents.has(agreement)) continue
      documents.add(agreement)
      result.push({ side, contract, revision, href })
    }
  }
  return result
}

function changes({ before, after }: TestComparison) {
  const previous = new Map(before.map(row => [row.key, row]))
  const counts = { added: 0, changed: 0, removed: 0 }
  for (const row of after) {
    const change = passageChange(previous.get(row.key), row)
    if (change === "added" || change === "changed") counts[change]++
    previous.delete(row.key)
  }
  return { ...counts, removed: previous.size }
}

async function lastSlot(client: PoolClient, scope: ContractScope, test: TestRef) {
  const { rows: [row] } = await client.query<{ id: string }>(`
    SELECT run_id AS id FROM crossclause.contract_test_run_slot
    WHERE (organisation_id, project_id, contract_id, actor_id, test_id) = ($1, $2, $3, $4, $5)
    ORDER BY position DESC LIMIT 1
  `, [scope.organisationId, scope.projectId, scope.contractId, scope.actorId, test.id])
  return row?.id ?? null
}

async function localPlan(pool: Pool, scope: ContractScope, { test, revision }: BatchItem): Promise<Plan | Blocked> {
  // Unlike browsing a comparison, recording one requires up-to-date memory.
  const request = { action: "record", test, revision } as const
  return withOrganisationRead<Plan | Blocked>(pool, scope, async client => {
    const preview = await compareContractTest(client, scope, request)
    if (preview.status !== "ready") return blocked(preview.status)
    const { comparison } = preview
    const previous = await lastSlot(client, scope, test)
    return {
      quote: { maxPence: 0, revisions: revisions(comparison) },
      binding: JSON.stringify([comparison.stamp, previous]),
      run: () => withOrganisationWrite<BatchOutcome>(pool, scope, async client => {
        const current = await compareContractTest(client, scope, request, true)
        if (current.status !== "ready") return { status: current.status }
        if (current.comparison.stamp !== comparison.stamp || !await lockHistory(client, scope, test)) return { status: "stale" }
        // Serialise concurrent clicks against the slot that was current at preview.
        if (await lastSlot(client, scope, test) !== previous) return { status: "duplicate" }
        return await recordResult(client, scope, test, current)
          ? { status: "recorded", pence: 0, changes: changes(current.comparison) } : { status: "stale" }
      }),
    }
  })
}

async function aiPlan(pool: Pool, scope: ContractScope, secret: string, { test, revision }: BatchItem,
  locale: BatchRequest["locale"], issuance: { id: string; issued: string }, subtotal: number): Promise<Plan | Blocked> {
  const grant = await readProjectAiPolicy(pool, scope)
  if (!grant) return blocked("denied")
  const { routes, monthlyPence } = grant.policy
  const route = modelFor("review", routes)
  const depth = modelConnection(route)?.choice.reasoning ? depthFor("review", routes) : "auto"
  const request = { action: "review", test, revision, locale, route, depth } as const
  const inspect = () => reviewContractTest(pool, scope, secret, request, { issuance })
  const preview = await inspect()
  if (preview.status === "reviewed") return blocked("invalid")
  if (preview.status !== "preview") return blocked(preview.status)
  const { approval, maxPence, comparison, model, provider, origin, retentionDays, instructions, input, bytes } = preview
  // This is only an estimate. The existing atomic reservation checks this month's
  // actual and pending spend again before each provider request.
  if (!Number.isSafeInteger(maxPence) || maxPence < 0 || subtotal + maxPence > monthlyPence) return blocked("budget")
  return {
    quote: { maxPence, revisions: revisions(comparison),
      details: { model, provider, origin, depth, retentionDays, instructions, input, bytes } },
    binding: approval,
    stillCurrent: async () => {
      const current = await inspect()
      return current.status === "preview" && current.approval === approval
    },
    run: async () => {
      const charge: { pence?: number } = {}
      const result = await reviewContractTest(pool, scope, secret, { ...request, approval }, {
        settled: pence => { charge.pence = pence },
      }).catch(() => null)
      if (!result || result.status === "preview") return { status: "uncertain", ...charge }
      if (result.status !== "reviewed") return { status: result.status, ...charge }
      return { status: "reviewed", pence: result.pence, summary: result.assessment.summary }
    },
  }
}

export async function runMemoryBatch(pool: Pool, scope: OrganisationScope, secret: string,
  request: BatchRequest): Promise<BatchResponse> {
  const { actorId, organisationId } = scope
  if (!secret || !uuid(actorId) || !uuid(organisationId)) return blocked("denied")
  if (!validBatch(request)) return blocked("invalid")
  const { items, mode, locale, approval } = request
  if (approval !== undefined && (typeof approval !== "string" || approval.length > 430)) return blocked("expired")
  const [issued, ...ids] = approval === undefined ? [String(Date.now()), ...items.map(() => randomUUID())] : approval.split(".")
  const signature = approval === undefined ? null : ids.pop()
  const expiry = Number(issued) + lifetime
  if (!/^\d{13}$/.test(issued) || Number(issued) > Date.now() || expiry <= Date.now() ||
      ids.length !== items.length || !ids.every(uuid) || new Set(ids).size !== ids.length ||
      (approval !== undefined && !/^[\w-]{43}$/.test(signature ?? ""))) return blocked("expired")

  // Derive the exact same single-use approvals at confirmation. The browser
  // receives only the nonces and a single MAC over the ordered, scoped batch.
  const plans: Plan[] = []
  let maxPence = 0
  for (const [index, item] of items.entries()) {
    const target = { actorId, organisationId, projectId: item.projectId, contractId: item.contractId }
    const plan = await (mode === "local" ? localPlan(pool, target, item) :
      aiPlan(pool, target, secret, item, locale, { id: ids[index], issued }, maxPence)).catch(() => blocked("unavailable"))
    if ("status" in plan) return { ...plan, index }
    plans.push(plan)
    maxPence += plan.quote.maxPence
  }
  if (Date.now() >= expiry) return blocked("expired")
  const bindings = items.map(({ projectId, contractId, revision, test }, index) =>
    [projectId, contractId, revision, test.id, test.version, plans[index].binding, plans[index].quote.maxPence])
  const expected = createHmac("sha256", secret).update(JSON.stringify([
    "memory-dashboard-v1", actorId, organisationId, mode, locale, issued, ids, bindings,
  ])).digest("base64url")
  if (approval === undefined) return {
    status: "quoted", maxPence, approval: [issued, ...ids, expected].join("."), expires: new Date(expiry).toISOString(),
    quotes: plans.map(plan => plan.quote),
  }
  if (!signature || !timingSafeEqual(Buffer.from(signature), Buffer.from(expected))) return blocked("expired")

  const outcomes: BatchOutcome[] = items.map(() => ({ status: "skipped" }))
  for (const [index, plan] of plans.entries()) {
    const result: BatchOutcome = Date.now() >= expiry ? { status: "expired" } :
      await plan.run().catch(() => ({ status: mode === "ai" ? "uncertain" : "unavailable" } as const))
    outcomes[index] = result
    if (result.status !== "reviewed" && result.status !== "recorded") break
  }
  // A later call may have taken minutes. Revalidate earlier summaries before
  // returning them, retaining the settled costs even when access has changed.
  for (const [index, { stillCurrent }] of plans.entries()) {
    const result = outcomes[index]
    if (result.status !== "reviewed" || !stillCurrent) continue
    if (!await stillCurrent().catch(() => false)) outcomes[index] = { status: "withheld", pence: result.pence }
  }
  return { status: "finished", outcomes }
}
