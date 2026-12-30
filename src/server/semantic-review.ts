// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import type { Pool, PoolClient } from "pg"
import english from "../i18n/messages/en-GB.json" with { type: "json" }
import russian from "../i18n/messages/ru.json" with { type: "json" }
import { previewClauseProposalEdits, readDraft, type OrderedDraft } from "../lib/contract.ts"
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
import { issueScenarioTicket, type ScenarioBatch } from "./scenario-ticket.ts"
import { parseSemanticReview, parseSemanticStrengthening, semanticInstructions } from "./semantic-evidence.ts"

export function validScenarioTarget(value: SemanticTarget) {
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

export function runSemanticReview(pool: Pool, scope: ContractScope, secret: string,
  request: SemanticRequest, approval?: string): Promise<SemanticResponse> {
  const keys = ["target", "role", "locale", "route", "depth", "revision"]
  if (!(request?.strengthen === true ? exact(request, [...keys, "strengthen"]) : exact(request, keys)) ||
      !validScenarioTarget(request.target) || (request.role !== "supplier" && request.role !== "client") ||
      (request.locale !== "en-GB" && request.locale !== "ru")) return Promise.resolve({ status: "invalid" })
  return review(pool, scope, secret, request, approval)
}

// Both the projected preview and actual recheck are read-only, use the same
// scenario, and bind the approval to a single attributed proposal batch.
export function replayScenario(pool: Pool, scope: ContractScope, secret: string, batch: ScenarioBatch, approval: string) {
  const { strengthen: _, ...request } = batch.request
  return review(pool, scope, secret, { ...request, revision: request.revision + 1 }, approval, { batch: batch.batch })
}

async function review(pool: Pool, scope: ContractScope, secret: string, request: SemanticRequest,
  approval?: string, replay?: { batch: string; projection?: OrderedDraft }): Promise<SemanticResponse> {
  const { organisationId, projectId, contractId } = scope
  const { target, locale, revision, role, strengthen } = request
  const keys = [organisationId, projectId, contractId, revision]
  const result = await runMeteredReview<ReviewData>(pool, scope, secret, request, approval, {
    binding: ["semantic-review-v1", target.kind, target.id, target.version, locale, role,
      ...(replay ? ["replay", replay.batch] : strengthen ? ["strengthen"] : [])],
    previewNext: !!replay?.projection,
    enabled: policy => semanticReviewEnabled(policy) && (!strengthen || policy.purposes.includes("drafting")),
    instructions: semanticInstructions(locale, strengthen), fields: ["question", "document"],
    current: async (client, lock) => {
      if (strengthen && !(await client.query("SELECT FROM crossclause.contract WHERE " +
        "(organisation_id, project_id, contract_id) = ($1, $2, $3) AND crossclause.can_discuss_contract($1, $2, $3)",
        keys.slice(0, 3))).rowCount) return false
      if (target.kind !== "company") return true
      if (lock) await client.query("SELECT pg_advisory_xact_lock_shared(hashtextextended('company-experience:' || $1::uuid::text, 0))",
        [organisationId])
      return !!await activeExperienceRule(client, organisationId, target.id, target.version)
    },
    prepare: async client => {
      const context = await readContext(client, organisationId, request)
      if (!context) return null
      const { rows: [row] } = await client.query<{ draft: string }>(`
        SELECT r.draft::text AS draft FROM crossclause.contract_revision r
        JOIN crossclause.contract c USING (organisation_id, project_id, contract_id)
        WHERE (r.organisation_id, r.project_id, r.contract_id, r.revision) = ($1, $2, $3, $4)
          AND c.head_revision = r.revision AND crossclause.can_edit_project($1, $2)
          AND (NOT $5::boolean OR crossclause.can_discuss_contract($1, $2, $3))
          AND ($6::uuid IS NULL OR (r.proposal_batch AND r.request_id = $6 AND r.created_by = $7))
      `, [...keys, !!strengthen, replay && !replay.projection ? replay.batch : null, scope.actorId])
      if (!row) return null
      const draft = replay?.projection ?? readDraft(row.draft)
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
  const { data: { context, draft }, model, pence, text, created, version } = result
  const reading = { status: "reviewed", context, model, revision, pence } as const
  if (!strengthen) {
    const assessment = parseSemanticReview(text, draft, context)
    return assessment ? { ...reading, result: assessment } : { status: "invalidReview" }
  }
  const parsed = parseSemanticStrengthening(text, draft, context)
  if (!parsed) return { status: "invalidReview" }
  const { edits, result: assessment } = parsed
  if (!edits.length) return { ...reading, result: assessment }
  const projected = previewClauseProposalEdits(draft, edits.map((edit, index) =>
    ({ ...edit, number: index + 1, baseClause: draft.clauses[edit.clause] })))
  if (projected.status !== "ready") return { status: "invalidReview" }
  const batch = randomUUID()
  const { strengthen: _, ...readOnly } = request
  const plan = await review(pool, scope, secret, readOnly, undefined, { batch, projection: projected.draft })
    .catch(() => null)
  const preview = plan?.status === "preview" ? plan : undefined
  const ticket = issueScenarioTicket(secret, scope, {
    batch, request, model, edits, created, version, replayApproval: preview?.approval,
  })
  return { ...reading, result: assessment, proposal: { ticket, edits, replay: preview } }
}
