// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { aiPurposes, type AiProvider, type AiPurpose } from "../lib/ai-policy.ts"
import type { ReasoningDepth } from "../lib/model-chat.ts"
import { validUuid, withOrganisationRead, type OrganisationScope } from "./organisations.ts"

export const usagePageSize = 20
export const usageStatuses = ["settled", "reserved"] as const

export type UsageTotals = {
  count: number
  spentPence: number
  reservedPence: number
  outstanding: number
  inputTokens: number | null
  outputTokens: number | null
  cachedTokens: number | null
  missingTokens: number
  missingCache: number
}

type UsageRun = {
  requestId: string
  reservedAt: string
  projectId: string | null
  projectName: string | null
  contractId: string | null
  title: string | null
  provider: AiProvider
  providerLabel: string | null
  routeId: string | null
  reasoningDepth: ReasoningDepth | null
  purpose: AiPurpose
  requestedModel: string | null
  returnedModel: string | null
  bytes: number
  pencePerDollar: number | null
  maxPence: number
  spentPence: number | null
  status: typeof usageStatuses[number]
  inputTokens: number | null
  outputTokens: number | null
  cachedTokens: number | null
}

type UsageReport = {
  month: string
  monthlyPence: number
  remainingPence: number
  spentPence: number
  reservedPence: number
  outstanding: number
  totals: UsageTotals
  byModel: (UsageTotals & { model: string | null; provider: AiProvider | null; providerLabel: string | null })[]
  byPurpose: (UsageTotals & { purpose: AiPurpose })[]
  models: string[]
  runs: UsageRun[]
  projects: { id: string; name: string }[]
  contracts: { id: string; title: string; project: string }[]
}

function parseFilters(raw: Record<string, unknown>) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const { month, project = "", contract = "", purpose = "", model = "", status = "", page: requested = 1 } = raw
  const page = typeof requested === "string" && /^[1-9]\d{0,8}$/.test(requested) ? Number(requested) : requested
  if (typeof page !== "number" || !Number.isInteger(page) || page < 1 || page > 999_999_999) return null
  if (month !== undefined && (typeof month !== "string" || !/^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(month))) return null
  if (typeof project !== "string" || (project && !validUuid(project)) ||
      typeof contract !== "string" || (contract && !validUuid(contract)) ||
      typeof purpose !== "string" || (purpose && !aiPurposes.some(item => item === purpose)) ||
      typeof model !== "string" || (model && !/^[A-Za-z0-9][A-Za-z0-9._:/+-]{0,127}$/.test(model)) ||
      typeof status !== "string" || (status && !usageStatuses.some(item => item === status))) return null
  return { month, project: project.toLowerCase(), contract: contract.toLowerCase(), purpose, model, status, page }
}

export async function readAiUsage(pool: Pool, scope: OrganisationScope, query: Record<string, unknown> = {}) {
  const filters = parseFilters(query)
  if (!filters || !validUuid(scope.organisationId) || !validUuid(scope.actorId)) return null
  const { month, project, contract, purpose, model, status, page } = filters
  return withOrganisationRead(pool, scope, async client => {
    // A single snapshot keeps totals, the selected page and the available budget in step.
    // Only live, same-generation resources supply names or IDs. Removed runs still count.
    const { rows: [report] } = await client.query<UsageReport>(`
      WITH period AS (
        SELECT date_trunc('month', statement_timestamp() AT TIME ZONE 'UTC')::date AS today
      ), entries AS (
        SELECT r.request_id AS "requestId", r.reserved_at AS "reservedAt", policy.provider, r.purpose,
          r.provider_label AS "providerLabel", r.route_id AS "routeId", r.reasoning_depth AS "reasoningDepth",
          p.project_id AS "projectId", p.name AS "projectName", c.contract_id AS "contractId", c.title,
          r.requested_model AS "requestedModel", r.returned_model AS "returnedModel",
          r.input_tokens AS "inputTokens", r.output_tokens AS "outputTokens", r.cached_tokens AS "cachedTokens",
          r.pence_per_dollar AS "pencePerDollar", r.request_bytes AS bytes, r.max_pence AS "maxPence",
          r.actual_pence AS "spentPence", CASE WHEN r.actual_pence IS NULL THEN 'reserved' ELSE 'settled' END AS status
        FROM crossclause.ai_budget_reservation AS r
        JOIN crossclause.ai_policy_version AS policy ON (policy.organisation_id, policy.version) =
          (r.organisation_id, r.policy_version)
        LEFT JOIN crossclause.project AS p ON (p.organisation_id, p.project_id) = (r.organisation_id, r.project_id)
          AND p.created_at = policy.project_created_at[array_position(policy.project_ids, r.project_id)]
        LEFT JOIN crossclause.contract AS c ON (c.organisation_id, c.project_id, c.contract_id, c.created_at) =
          (p.organisation_id, p.project_id, r.contract_id, r.contract_created_at)
        WHERE r.organisation_id = $1 AND r.budget_month = coalesce($3::date, (SELECT today FROM period))
      ), selected AS (
        SELECT * FROM entries
        WHERE ($4::uuid IS NULL OR "projectId" = $4) AND ($5::uuid IS NULL OR "contractId" = $5)
          AND ($6::text IS NULL OR purpose = $6) AND ($7::text IS NULL OR coalesce("requestedModel", 'unknown') = $7)
          AND ($8::text IS NULL OR status = $8)
      ), summaries AS (
        SELECT "requestedModel" AS model, "providerLabel", fallback AS provider, purpose,
          grouping("requestedModel", purpose) AS category,
          count(*) AS count, coalesce(sum("spentPence"), 0) AS "spentPence",
          coalesce(sum("maxPence") FILTER (WHERE "spentPence" IS NULL), 0) AS "reservedPence",
          count(*) - count("spentPence") AS outstanding, sum("inputTokens") AS "inputTokens",
          sum("outputTokens") AS "outputTokens", sum("cachedTokens") AS "cachedTokens",
          count(*) - count("inputTokens") AS "missingTokens", count(*) - count("cachedTokens") AS "missingCache"
        FROM (SELECT *, CASE WHEN "providerLabel" IS NULL THEN provider END AS fallback FROM selected) AS labelled
        GROUP BY GROUPING SETS ((), ("requestedModel", "providerLabel", fallback), (purpose))
      ), allowance AS (
        SELECT coalesce((SELECT monthly_pence FROM crossclause.ai_policy_version
          WHERE organisation_id = $1 ORDER BY version DESC LIMIT 1), 0) AS budget,
          coalesce(sum(coalesce(actual_pence, max_pence)), 0) AS committed
        FROM crossclause.ai_budget_reservation WHERE organisation_id = $1 AND budget_month = (SELECT today FROM period)
      )
      SELECT to_char(coalesce($3::date, period.today), 'YYYY-MM') AS month, budget AS "monthlyPence",
        greatest(0, budget - committed)::integer AS "remainingPence",
        (SELECT coalesce(sum("spentPence"), 0)::integer FROM entries) AS "spentPence",
        (SELECT coalesce(sum("maxPence"), 0)::integer FROM entries WHERE "spentPence" IS NULL) AS "reservedPence",
        (SELECT count(*)::integer FROM entries WHERE "spentPence" IS NULL) AS outstanding,
        (SELECT to_jsonb(s) - ARRAY['category', 'model', 'purpose', 'provider', 'providerLabel']
          FROM summaries s WHERE category = 3) AS totals,
        coalesce((SELECT jsonb_agg(to_jsonb(s) - 'category' - 'purpose' ORDER BY model, "providerLabel", provider) FROM summaries s
          WHERE category = 1), '[]') AS "byModel",
        coalesce((SELECT jsonb_agg(to_jsonb(s) - ARRAY['category', 'model', 'provider', 'providerLabel'] ORDER BY purpose) FROM summaries s
          WHERE category = 2), '[]') AS "byPurpose",
        coalesce((SELECT jsonb_agg(id ORDER BY id) FROM (
          SELECT DISTINCT coalesce("requestedModel", 'unknown') AS id FROM entries
        ) AS models), '[]') AS models,
        coalesce((SELECT jsonb_agg(row_data ORDER BY "reservedAt" DESC, "requestId" DESC) FROM (
          SELECT * FROM selected ORDER BY "reservedAt" DESC, "requestId" DESC LIMIT $9 OFFSET $10
        ) AS row_data), '[]') AS runs,
        coalesce((SELECT jsonb_agg(jsonb_build_object('id', project_id, 'name', name) ORDER BY name, project_id)
          FROM crossclause.project WHERE organisation_id = $1), '[]') AS projects,
        coalesce((SELECT jsonb_agg(item ORDER BY project, title, id) FROM (
          SELECT DISTINCT "contractId" AS id, title, "projectName" AS project FROM entries WHERE "contractId" IS NOT NULL
        ) AS item), '[]') AS contracts
      FROM crossclause.membership AS owner CROSS JOIN period CROSS JOIN allowance
      WHERE owner.organisation_id = $1 AND owner.account_id = $2 AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL
        AND ($7::text IS NULL OR $7 = 'unknown' OR EXISTS (SELECT FROM crossclause.ai_budget_reservation
          WHERE organisation_id = $1 AND requested_model = $7))
    `, [scope.organisationId, scope.actorId, month ? month + "-01" : null, project || null, contract || null,
      purpose || null, model || null, status || null, usagePageSize, (page - 1) * usagePageSize])
    if (!report) return null
    // Keep a valid selection visible when the next month has no matching calls.
    if (model && !report.models.includes(model)) report.models.push(model)
    return { ...report, filters: { ...filters, month: report.month } }
  })
}
