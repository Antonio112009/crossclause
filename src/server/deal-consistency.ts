// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { isClauseId } from "../lib/contract.ts"
import { dealSourceLimit, dealTextLimit, type DealContext, type DealInput, type DealRequest, type DealResult } from "../lib/deal-consistency.ts"
import { exact } from "./agent-suggestions.ts"
import { documentConversationsEnabled } from "./chat-enabled.ts"
import type { ContractScope } from "./contracts.ts"
import { dealInstructions, parseDeal } from "./deal-assessment.ts"
import { dealCurrent, readDealBase, readDealVersion, resolveDeal } from "./deal-sources.ts"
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

export async function reviewDeal(pool: Pool, scope: ContractScope, secret: string, request: DealRequest,
  approval?: string): Promise<DealResult> {
  if (!dealScope(scope)) return { status: "denied" }
  if (!validDeal(request)) return { status: "invalid" }
  const result = await runMeteredReview<DealContext>(pool, scope, secret, request, approval, {
    binding: ["deal-consistency-v1", request.locale, JSON.stringify(request.sources.map(selection))],
    fields: ["question", "document", "deal"],
    enabled: policy => dealEnabled() && documentConversationsEnabled() && policy.enabled &&
      policy.purposes.includes("review") && policy.fields.includes("question") &&
      policy.fields.includes("document") && policy.fields.includes("deal"),
    instructions: dealInstructions(request.locale),
    current: (client, lock) => dealCurrent(client, scope, request, lock),
    prepare: async client => {
      const data = await resolveDeal(client, scope, request)
      if (!data) return null
      if (!data.clauses.some(item => item.text.trim())) return "empty"
      return { data, input: JSON.stringify(data) }
    },
  })
  if (result.status === "preview") {
    const { data: _, ...preview } = result
    return preview
  }
  if (result.status !== "completed") return result
  const findings = parseDeal(result.text, result.data)
  return findings ? { status: "reviewed", findings, pence: result.pence, model: result.model } : { status: "invalidReview" }
}
