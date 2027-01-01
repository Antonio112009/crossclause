// SPDX-License-Identifier: AGPL-3.0-only
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto"
import type { Pool, PoolClient } from "pg"
import type { PlanCall } from "../lib/chat-review-plan.ts"
import { depthFor, modelFor } from "../lib/model-chat.ts"
import { playbookBatchLimit, type PlaybookBatchIssue, type PlaybookBatchOutcome, type PlaybookBatchRequest,
  type PlaybookBatchResult } from "../lib/playbook-batch.ts"
import type { AssessRequest } from "../lib/playbook-enforcement.ts"
import { selectedPlaybooks } from "./agent-playbooks.ts"
import { exact } from "./agent-suggestions.ts"
import { prepareAiReservation, readAiPolicy, readProjectAiPolicy } from "./ai-policy.ts"
import type { ContractScope } from "./contracts.ts"
import { modelConnection } from "./model-catalogue.ts"
import { readOrganisationTwoFactor } from "./organisation-two-factor.ts"
import { validUuid, withOrganisationWrite, type OrganisationScope } from "./organisations.ts"
import { runPlaybookIntelligence } from "./playbook-intelligence.ts"

type Blocked = Extract<PlaybookBatchResult, { status: "blocked" }>
type Plan = {
  scope: ContractScope
  request: AssessRequest
  quote: PlanCall
  approval: string
  reserve: NonNullable<ReturnType<typeof prepareAiReservation>>
}
const blocked = (reason: PlaybookBatchIssue): Blocked => ({ status: "blocked", reason })
const uuid = (id: unknown) => typeof id === "string" && validUuid(id)
const version = (n: number) => Number.isInteger(n) && n > 0 && n <= 2_147_483_647

function validBatch(request: PlaybookBatchRequest) {
  const keys = ["locale", "items", "playbook"]
  if (!exact(request, request?.approval === undefined ? keys : [...keys, "approval"]) ||
      (request.locale !== "en-GB" && request.locale !== "ru") || !exact(request.playbook, ["id", "version"]) ||
      !uuid(request.playbook.id) || !version(request.playbook.version) || !Array.isArray(request.items) ||
      !request.items.length || request.items.length > playbookBatchLimit) return false
  const seen = new Set<string>()
  for (const item of request.items) {
    if (!exact(item, ["projectId", "contractId", "revision"]) || !uuid(item.projectId) ||
        !uuid(item.contractId) || !version(item.revision)) return false
    const key = (item.projectId + "/" + item.contractId).toLowerCase()
    if (seen.has(key)) return false
    seen.add(key)
  }
  return true
}

// Editors may not read the organisation ledger. Trial the whole selection
// against the normal accounting rules, including other projects' holds.
// Release every trial reservation before returning or contacting a model.
async function preflight(pool: Pool, scope: OrganisationScope, secret: string, plans: Plan[],
  authorised: (client: PoolClient) => Promise<boolean>): Promise<Blocked | null> {
  return withOrganisationWrite(pool, scope, async client => {
    await client.query("SAVEPOINT playbook_preflight")
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('organisation-member-revocation:' || $1::uuid::text, 0))",
      [scope.organisationId])
    if (!await authorised(client)) return blocked("denied")
    let failure: Blocked | null = null
    for (const [index, plan] of plans.entries()) {
      const { projectId, contractId } = plan.scope
      const current = await client.query(`
        SELECT FROM crossclause.contract
        WHERE (organisation_id, project_id, contract_id, head_revision) = ($1,$2,$3,$4)
          AND crossclause.can_edit_project($1,$2) FOR SHARE
      `, [scope.organisationId, projectId, contractId, plan.request.revision])
      if (!current.rowCount || !await selectedPlaybooks(client, plan.scope, secret, [plan.request.playbook], true)) {
        failure = { ...blocked("stale"), index }
        break
      }
      const check = await plan.reserve(client)
      if (check !== "reserved") {
        failure = { ...blocked(check), index }
        break
      }
    }
    await client.query("ROLLBACK TO SAVEPOINT playbook_preflight")
    return failure
  })
}

export async function runPlaybookBatch(pool: Pool, scope: OrganisationScope, secret: string,
  request: PlaybookBatchRequest, factorConfirmed: boolean): Promise<PlaybookBatchResult> {
  if (!secret || !uuid(scope?.organisationId) || !uuid(scope?.actorId)) return blocked("denied")
  if (!validBatch(request)) return blocked("invalid")
  const { items, playbook, locale, approval } = request
  if (approval !== undefined && (typeof approval !== "string" || approval.length > 430)) return blocked("expired")
  const [issued, ...ids] = approval === undefined ? [String(Date.now()), ...items.map(() => randomUUID())] : approval.split(".")
  const signature = approval === undefined ? undefined : ids.pop()
  const expiry = Number(issued) + 300_000
  if (!/^\d{13}$/.test(issued) || Number(issued) > Date.now() || Date.now() >= expiry ||
      ids.length !== items.length || !ids.every(uuid) || new Set(ids).size !== ids.length ||
      (approval !== undefined && !/^[\w-]{43}$/.test(signature ?? ""))) return blocked("expired")

  // Several paid calls can outlive the initial session check. Pin the
  // organisation's factor policy across the quote, admission and storage.
  const factor = await readOrganisationTwoFactor(pool, scope)
  if (!factor || (factor.required && !factorConfirmed)) return blocked("denied")
  const authorised = async (client: PoolClient) => (await client.query(`
    SELECT FROM crossclause.organisation WHERE organisation_id = $1 AND two_factor_version = $2
      AND ($3 OR NOT two_factor_required)
  `, [scope.organisationId, factor.version, factorConfirmed])).rowCount === 1

  // Project inclusion is checked for each agreement by the metered preview.
  // All projects in one organisation must use the same active policy version.
  const grant = await readProjectAiPolicy(pool, { ...scope, projectId: items[0].projectId })
  if (!grant) return { ...blocked("denied"), index: 0 }
  const { routes, provider, monthlyPence, runPence } = grant.policy
  const route = modelFor("review", routes)
  const depth = modelConnection(route)?.choice.reasoning ? depthFor("review", routes) : "auto"
  const plans: Plan[] = []
  let maxPence = 0
  for (const [index, { projectId, contractId, revision }] of items.entries()) {
    const target = { ...scope, projectId, contractId }
    const check = { action: "assess", revision, playbook, locale, route, depth } as const
    const id = ids[index]
    const result = await runPlaybookIntelligence(pool, target, secret, check, undefined, undefined, { id, issued })
    if (result.status !== "preview") {
      if ("pence" in result) return blocked("invalid")
      return { ...blocked(result.status), index }
    }
    const { status: _, approval: single, ...quote } = result
    const reserve = prepareAiReservation(target, {
      id, version: grant.version, provider, purpose: "review", fields: ["question", "document"],
      bytes: quote.bytes, retentionDays: quote.retentionDays, maxPence: quote.maxPence,
    })
    if (!reserve) return blocked("invalid")
    plans.push({ scope: target, request: check, quote, approval: single, reserve })
    maxPence += quote.maxPence
  }

  // No individual approval leaves this function. Re-create each signature
  // from the original nonce and exact current request before any dispatch.
  const expected = createHmac("sha256", secret).update(JSON.stringify([
    "playbook-batch-v1", scope.actorId, scope.organisationId, factor.version, issued, ids, locale, playbook.id, playbook.version,
    plans.map(plan => [plan.scope.projectId, plan.scope.contractId, plan.request.revision, plan.approval]),
  ])).digest("base64url")
  if (approval !== undefined && (!signature || !timingSafeEqual(Buffer.from(signature), Buffer.from(expected)))) {
    return blocked("expired")
  }
  const owner = await readAiPolicy(pool, scope)
  const limits = { maxPence, monthlyPence, runPence, ...(owner?.version === grant.version && {
    availablePence: Math.max(0, monthlyPence - owner.spentPence - owner.reservedPence),
  }) }
  if (maxPence > runPence) return { ...blocked("budget"), ...limits }
  const refusal = await preflight(pool, scope, secret, plans, authorised)
  if (refusal) return refusal.reason === "budget" ? { ...refusal, ...limits } : refusal
  if (Date.now() >= expiry) return blocked("expired")
  if (approval === undefined) return {
    status: "quoted", quotes: plans.map(plan => plan.quote), ...limits,
    approval: [issued, ...ids, expected].join("."), expires: new Date(expiry).toISOString(),
  }

  // Every real call competes for funds again. Keep settled charges even
  // when an answer is unusable and leave all subsequent items untouched.
  const outcomes: PlaybookBatchOutcome[] = plans.map(() => ({ status: "skipped" }))
  for (const [index, plan] of plans.entries()) {
    if (Date.now() >= expiry) {
      outcomes[index] = { status: "expired" }
      break
    }
    const result = await runPlaybookIntelligence(pool, plan.scope, secret, plan.request, plan.approval,
      { current: authorised }).catch(() => null)
    if (!result || result.status === "preview" || result.status === "drafted" || result.status === "recommended") {
      outcomes[index] = { status: "uncertain" }
      break
    }
    outcomes[index] = { status: result.status, ...(result.pence !== undefined && { pence: result.pence }) }
    if (result.status !== "assessed") break
  }
  return { status: "finished", outcomes }
}
