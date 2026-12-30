// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool, PoolClient } from "pg"
import english from "../i18n/messages/en-GB.json" with { type: "json" }
import russian from "../i18n/messages/ru.json" with { type: "json" }
import { readDraft, type OrderedDraft } from "../lib/contract.ts"
import { scenarioCatalogue } from "../lib/scenario-catalogue.ts"
import { scenarioIds, scenarioVersion } from "../lib/scenarios.ts"
import type { SemanticContext, SemanticRequest, SemanticResponse, SemanticTarget } from "../lib/semantic-scenario.ts"
import { exact } from "./agent-suggestions.ts"
import { semanticReviewEnabled } from "./chat-enabled.ts"
import { activeExperienceRule } from "./company-experience.ts"
import { reviewWording } from "./contract-review.ts"
import type { ContractScope } from "./contracts.ts"
import { runMeteredReview } from "./metered-review.ts"
import { validUuid } from "./organisations.ts"
import { parseSemanticReview, semanticInstructions } from "./semantic-evidence.ts"

function validTarget(value: SemanticTarget) {
  if (value?.kind === "starter") {
    return exact(value, ["kind", "id", "version", "answer"]) && scenarioIds.includes(value.id) &&
      value.version === scenarioVersion && (value.answer === "yes" || value.answer === "unknown")
  }
  return exact(value, ["kind", "id", "version"]) && value.kind === "company" && typeof value.id === "string" &&
    validUuid(value.id) && Number.isInteger(value.version) && value.version > 0 && value.version <= 2_147_483_647
}

// Omit the candidate wording and detection phrases. They describe the check,
// never evidence that the agreement already includes the proposed protection.
async function readContext(client: PoolClient, organisationId: string,
  { target, role, locale }: SemanticRequest): Promise<SemanticContext | null> {
  if (target.kind === "starter") {
    const entry = scenarioCatalogue(locale, role).find(item => item.id === target.id)!
    return { event: entry.title, condition: entry.question, applicability: target.answer, safeguards: [entry.expected] }
  }
  const rule = await activeExperienceRule(client, organisationId, target.id, target.version)
  if (!rule) return null
  if (rule.topic === "custom") {
    return { event: rule.custom.event, applicability: "unknown", safeguards: rule.custom.criteria.map(item => item.question) }
  }
  const { events, signals } = (locale === "ru" ? russian : english).companyExperience
  return { event: events[rule.topic], applicability: "unknown", safeguards: rule.safeguards.map(key => signals[key]) }
}

type ReviewData = { context: SemanticContext; draft: OrderedDraft }

export async function runSemanticReview(pool: Pool, scope: ContractScope, secret: string,
  request: SemanticRequest, approval?: string): Promise<SemanticResponse> {
  if (!exact(request, ["target", "role", "locale", "route", "depth", "revision"]) || !validTarget(request.target) ||
      (request.role !== "supplier" && request.role !== "client") || (request.locale !== "en-GB" && request.locale !== "ru")) {
    return { status: "invalid" }
  }
  const { organisationId, projectId, contractId } = scope
  const { target, locale, revision, role } = request
  const result = await runMeteredReview<ReviewData>(pool, scope, secret, request, approval, {
    binding: ["semantic-review-v1", target.kind, target.id, target.version, locale, role],
    enabled: semanticReviewEnabled, instructions: semanticInstructions(locale), fields: ["question", "document"],
    current: target.kind === "company" ? async (client, lock) => {
      if (lock) await client.query("SELECT pg_advisory_xact_lock_shared(hashtextextended('company-experience:' || $1::uuid::text, 0))",
        [organisationId])
      return !!await activeExperienceRule(client, organisationId, target.id, target.version)
    } : undefined,
    prepare: async client => {
      const context = await readContext(client, organisationId, request)
      if (!context) return null
      const { rows: [row] } = await client.query<{ draft: string }>(`
        SELECT r.draft::text AS draft FROM crossclause.contract_revision r
        JOIN crossclause.contract c USING (organisation_id, project_id, contract_id)
        WHERE (r.organisation_id, r.project_id, r.contract_id, r.revision) = ($1, $2, $3, $4)
          AND c.head_revision = r.revision AND crossclause.can_edit_project($1, $2)
      `, [organisationId, projectId, contractId, revision])
      if (!row) return null
      const draft = readDraft(row.draft)
      const clauses = reviewWording(draft)
      if (!clauses.some(item => item.text.trim())) return "empty"
      return { input: JSON.stringify({ role, scenario: context, clauses }), data: { context, draft } }
    },
  })
  if (result.status === "preview") {
    const { data, ...preview } = result
    return { ...preview, context: data.context, clauseCount: data.draft.order.length }
  }
  if (result.status !== "completed") return result
  const { data: { context, draft }, model, pence, text } = result
  const review = parseSemanticReview(text, draft, context)
  return review ? { status: "reviewed", result: review, context, model, revision, pence } : { status: "invalidReview" }
}
