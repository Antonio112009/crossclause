// SPDX-License-Identifier: AGPL-3.0-only
import { createHash } from "node:crypto"
import type { Pool } from "pg"
import type { AiPolicy } from "../lib/ai-policy.ts"
import { isClauseId, type OrderedDraft } from "../lib/contract.ts"
import { dealSourceLimit, dealTargets, dealTextLimit, successorSource, type DealContext, type DealInput, type DealRequest, type DealResult } from "../lib/deal-consistency.ts"
import { exact } from "./agent-suggestions.ts"
import { documentConversationsEnabled } from "./chat-enabled.ts"
import { reviewWording } from "./contract-review.ts"
import type { ContractScope } from "./contracts.ts"
import { dealInstructions, parseDeal } from "./deal-assessment.ts"
import { canResolveDeal, dealCurrent, readDealBase, readDealVersion, resolutionDraft, resolveDeal } from "./deal-sources.ts"
import { comparison, type DealBatch } from "./deal-ticket.ts"
import { runMeteredReview } from "./metered-review.ts"
import { validRevision } from "./negotiation-assessment.ts"
import { validUuid, withOrganisationRead } from "./organisations.ts"

export function dealEnabled() {
  return process.env.CROSSCLAUSE_DEAL_CONSISTENCY === "1"
}

export function dealScope(scope: ContractScope) {
  return dealEnabled() && !!scope && [scope.organisationId, scope.projectId, scope.contractId, scope.actorId]
    .every(id => typeof id === "string" && validUuid(id))
}

function validSource(item: DealInput) {
  if (!item || !["source", "contract", "unknown"].includes(item.priority) ||
      !["agreed", "proposed", "unknown", "example"].includes(item.standing)) return false
  if (item.kind === "record") {
    return exact(item, ["kind", "priority", "standing", "id", "head", "revision", "clause"]) &&
      typeof item.id === "string" && validUuid(item.id) && validRevision(item.head) &&
      validRevision(item.revision) && item.revision <= item.head &&
      (item.clause === null || typeof item.clause === "string" && /^\d{1,6}(?:\.\d{1,6}){0,10}$/.test(item.clause))
  }
  if (item.kind === "round") {
    return exact(item, ["kind", "priority", "standing", "latest", "number", "clauseId"]) &&
      item.standing === "agreed" && validRevision(item.latest) && validRevision(item.number) &&
      item.number <= item.latest && isClauseId(item.clauseId)
  }
  return exact(item, ["kind", "priority", "standing", "text"]) &&
    ["proposal", "correspondence", "prior", "agreement"].includes(item.kind) &&
    typeof item.text === "string" && item.text.length <= dealTextLimit && !!item.text.trim() &&
    !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ud800-\udfff\p{Bidi_Control}]/u.test(item.text)
}

export function validDeal(request: DealRequest) {
  return exact(request, ["revision", "sources", "locale", "route", "depth"]) && validRevision(request.revision) &&
    (request.locale === "en-GB" || request.locale === "ru") &&
    Array.isArray(request.sources) && request.sources.length > 0 && request.sources.length <= dealSourceLimit &&
    Array.from(request.sources).every(validSource) &&
    request.sources.reduce((sum, item) => sum + ("text" in item ? item.text.length : 0), 0) <= dealTextLimit
}

export async function loadDeal(pool: Pool, scope: ContractScope) {
  if (!dealScope(scope)) return null
  return withOrganisationRead(pool, scope, client => readDealBase(client, scope))
}

export async function loadDealVersion(pool: Pool, scope: ContractScope, id: string, revision: number) {
  if (!dealScope(scope) || typeof id !== "string" || !validUuid(id) || !validRevision(revision)) return null
  return withOrganisationRead(pool, scope, client => readDealVersion(client, scope, id, revision))
}

// Two distinct versions or rounds can have identical wording. Sign the private
// selection as well as the exact model body, keeping database IDs off the wire.
function selection(item: DealInput) {
  if (item.kind === "record") return [item.kind, item.id, item.revision, item.head, item.clause]
  if (item.kind === "round") return [item.kind, item.clauseId, item.number, item.latest]
  return [item.kind]
}

export function dealPolicy(policy: AiPolicy) {
  return dealEnabled() && documentConversationsEnabled() && policy.enabled &&
    policy.purposes.includes("review") && policy.fields.includes("question") &&
    policy.fields.includes("document") && policy.fields.includes("deal")
}

export function evidenceDigest(context: DealContext) {
  return createHash("sha256").update(JSON.stringify(context)).digest("base64url")
}

export function reviewDeal(pool: Pool, scope: ContractScope, secret: string, request: DealRequest, approval?: string) {
  return compare(pool, scope, secret, request, approval)
}

type Recheck = Pick<DealBatch, "version" | "created" | "batch" | "request">

export function recheckDeal(pool: Pool, scope: ContractScope, secret: string, set: Recheck,
  choice: { projection: OrderedDraft } | { approval: string }) {
  const { request } = set
  const next = { ...request, revision: request.revision + 1,
    sources: request.sources.map(item => successorSource(item, scope.contractId)) }
  return "projection" in choice
    ? compare(pool, scope, secret, request, undefined, { set, next, projection: choice.projection })
    : compare(pool, scope, secret, next, choice.approval, { set, next })
}

async function compare(pool: Pool, scope: ContractScope, secret: string, request: DealRequest,
  approval?: string, replay?: { set: Recheck; next: DealRequest; projection?: OrderedDraft }): Promise<DealResult> {
  if (!dealScope(scope)) return { status: "denied" }
  if (!validDeal(request)) return { status: "invalid" }
  const result = await runMeteredReview<{ context: DealContext; drafting: boolean }>(pool, scope, secret, request, approval, {
    binding: ["deal-consistency-v1", request.locale, JSON.stringify((replay?.next ?? request).sources.map(selection)),
      ...(replay ? ["replay", replay.set.batch] : [])],
    basis: replay?.set,
    previewNext: !!replay?.projection,
    fields: ["question", "document", "deal"],
    enabled: dealPolicy,
    instructions: dealInstructions(request.locale),
    current: (client, lock) => dealCurrent(client, scope, request, lock),
    prepare: async client => {
      const context = await resolveDeal(client, scope, request)
      if (!context) return null
      if (replay?.projection) {
        context.clauses = reviewWording(replay.projection).map(({ clause, heading, text }) => ({ clause, heading, text }))
      } else if (replay && !await resolutionDraft(client, scope, request.revision, replay.set.batch)) return null
      if (!context.clauses.some(item => item.text.trim())) return "empty"
      const drafting = approval !== undefined && await canResolveDeal(client, scope)
      return { data: { context, drafting }, input: JSON.stringify(context) }
    },
  })
  if (result.status === "preview") {
    const { data: _, ...preview } = result
    return preview
  }
  if (result.status !== "completed") return result
  const { data: { context, drafting }, pence, model, created, version } = result
  const findings = parseDeal(result.text, context)
  if (!findings) return { status: "invalidReview" }
  const targets = dealTargets(findings, request.sources)
  const resolution = drafting && targets.length ? comparison.issue(secret, scope, {
    request, targets, created, version, digest: evidenceDigest(context),
  }) : undefined
  return { status: "reviewed", findings, pence, model, ...(resolution && { resolution }) }
}
