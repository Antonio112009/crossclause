// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool, PoolClient } from "pg"
import {
  aiFields, aiProviders, aiPurposes, disabledAiPolicy, parseAiPolicy, supportedAiRoutes,
  type AiField, type AiPolicy, type AiProvider, type AiPurpose,
} from "../lib/ai-policy.ts"
import { reasoningDepths, type ReasoningDepth } from "../lib/model-chat.ts"
import { modelCatalogue } from "./model-catalogue.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite, type OrganisationScope } from "./organisations.ts"
import type { ProjectScope } from "./projects.ts"

type Decision = { version: number; enabled: boolean; actorId: string; recordedAt: Date }
type Settings = {
  version: number
  policy: AiPolicy
  reservedPence: number
  spentPence: number
  history: Decision[]
}

type StoredPolicy = Omit<AiPolicy, "routes"> & { routes: AiPolicy["routes"] | null }

const limits = `provider, routes, purposes, fields, max_bytes AS "maxBytes", retention_days AS "retentionDays",
  monthly_pence AS "monthlyPence", run_pence AS "runPence"`

function readSettings({ routes, ...settings }: StoredPolicy) {
  return parseAiPolicy(routes === null ? settings : { ...settings, routes })
}

function validScope(scope: OrganisationScope) {
  return validUuid(scope.organisationId) && validUuid(scope.actorId)
}

function validAmount(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max
}

export async function readAiPolicy(pool: Pool, scope: OrganisationScope): Promise<Settings | null> {
  if (!validScope(scope)) return null
  return withOrganisationRead(pool, scope, async client => {
    // One database snapshot for the current version, recent decisions and this month's ledger.
    const { rows: [row] } = await client.query<StoredPolicy & { version: number | null; reservedPence: number; spentPence: number
      history: (Omit<Decision, "recordedAt"> & { recordedAt: string })[] | null }>(`
      WITH recent AS (
        SELECT * FROM crossclause.ai_policy_version WHERE organisation_id = $1 ORDER BY version DESC LIMIT 20
      )
      SELECT version, enabled, project_ids AS "projectIds", ${limits}, totals.*,
        (SELECT jsonb_agg(jsonb_build_object('version', version, 'enabled', enabled, 'actorId', actor_id,
          'recordedAt', recorded_at) ORDER BY version DESC) FROM recent) AS history
      FROM crossclause.membership AS owner
      LEFT JOIN (SELECT * FROM recent ORDER BY version DESC LIMIT 1) AS latest ON true
      CROSS JOIN (
        SELECT coalesce(sum(max_pence) FILTER (WHERE actual_pence IS NULL), 0)::integer AS "reservedPence",
          coalesce(sum(actual_pence), 0)::integer AS "spentPence"
        FROM crossclause.ai_budget_reservation WHERE organisation_id = $1
          AND budget_month = date_trunc('month', statement_timestamp() AT TIME ZONE 'UTC')::date
      ) AS totals
      WHERE owner.organisation_id = $1 AND owner.account_id = $2
        AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL
    `, [scope.organisationId, scope.actorId])
    if (!row) return null
    const { version, reservedPence, spentPence, history, ...settings } = row
    const policy = version === null ? disabledAiPolicy() : readSettings(settings)
    if (!policy) return null
    return { version: version ?? 0, policy, reservedPence, spentPence,
      history: (history ?? []).map(entry => ({ ...entry, recordedAt: new Date(entry.recordedAt) })) }
  })
}

export async function saveAiPolicy(pool: Pool, scope: OrganisationScope, version: number, policy: AiPolicy): Promise<boolean> {
  const next = parseAiPolicy(policy)
  if (!validScope(scope) || !next || !validAmount(version, 0, 2_147_483_646) ||
      (next.routes && !supportedAiRoutes(next, modelCatalogue()))) return false
  return withOrganisationWrite(pool, scope, async client => {
    const { rows } = await client.query<{ saved: boolean }>(
      "SELECT crossclause.save_ai_policy($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) AS saved",
      [scope.organisationId, version, next.enabled, next.provider, next.purposes, next.projectIds, next.fields,
        next.maxBytes, next.retentionDays, next.monthlyPence, next.runPence, next.routes ?? null],
    )
    return rows[0]?.saved === true
  })
}

export async function readProjectAiPolicy(pool: Pool, scope: ProjectScope): Promise<{ version: number; policy: AiPolicy } | null> {
  if (!validScope(scope) || !validUuid(scope.projectId)) return null
  return withOrganisationRead(pool, scope, async client => {
    const { rows: [row] } = await client.query<StoredPolicy & { version: number }>(`
      SELECT version, true AS enabled, ARRAY[$2::uuid] AS "projectIds", ${limits}
      FROM crossclause.project_ai_policy($1, $2)
    `, [scope.organisationId, scope.projectId])
    if (!row) return null
    const { version, ...settings } = row
    const policy = readSettings(settings)
    return policy ? { version, policy } : null
  })
}

export type RunRequest = {
  id: string
  version: number
  provider: AiProvider
  purpose: AiPurpose
  fields: AiField[]
  bytes: number
  retentionDays: number | null
  maxPence: number | null
  details?: {
    contractId: string
    model: string
    pencePerDollar: number
    route?: string
    providerLabel?: string
    depth?: ReasoningDepth
  }
}
type RunUsage = { model: string; inputTokens: number; outputTokens: number; cachedTokens: number | null }
type Admission = "reserved" | "denied" | "budget" | "duplicate"

export async function reserveAiRun(pool: Pool, scope: ProjectScope, input: RunRequest): Promise<Admission> {
  const reserve = prepareAiReservation(scope, input)
  return reserve ? withOrganisationWrite(pool, scope, reserve) : "denied"
}

// A simulation must admit every role in the round in the same transaction.
export function prepareAiReservation(scope: ProjectScope, input: RunRequest) {
  if (!validScope(scope) || !validUuid(scope.projectId) || !input || typeof input.id !== "string" || !validUuid(input.id) ||
      !validAmount(input.version, 1, 2_147_483_647) || !aiProviders.includes(input.provider) || !aiPurposes.includes(input.purpose) ||
      !Array.isArray(input.fields) || !input.fields.includes("question") || input.fields.some(field => !aiFields.includes(field)) ||
      new Set(input.fields).size !== input.fields.length || !validAmount(input.bytes, 1, 1_048_576) ||
      !validAmount(input.retentionDays, 0, 365) || !validAmount(input.maxPence, 0, 2_147_483_647)) return null
  const { details } = input
  if (details !== undefined) {
    if (!details || typeof details.contractId !== "string" || !validUuid(details.contractId) ||
        !validAmount(details.pencePerDollar, 1, 999)) return null
    const { route = details.model, providerLabel = "OpenAI", depth = "auto" } = details
    const choice = modelCatalogue().find(item => item.id === route)
    if (!choice || choice.model !== details.model || choice.provider !== providerLabel ||
        !reasoningDepths.includes(depth) || (depth !== "auto" && !choice.reasoning)) return null
  }
  return async (client: PoolClient): Promise<Admission> => {
    // Read only the accessible contract's creation time as the application role.
    // Keeping the timestamp in PostgreSQL preserves its full precision.
    const { rows } = await client.query<{ result: Admission }>(
      `SELECT crossclause.reserve_ai_run($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::uuid,
        (SELECT created_at FROM crossclause.contract
         WHERE (organisation_id, project_id, contract_id) = ($1, $2, $11)
           AND crossclause.can_edit_project(organisation_id, project_id)), $12, $13, $14, $15, $16) AS result`,
      [scope.organisationId, scope.projectId, input.id, input.version, input.provider, input.purpose, input.fields,
        input.bytes, input.retentionDays, input.maxPence, details?.contractId ?? null, details?.model ?? null,
        details?.pencePerDollar ?? null, details?.route ?? null, details?.providerLabel ?? null, details?.depth ?? null],
    )
    return rows[0]?.result ?? "denied"
  }
}

export async function settleAiRun(pool: Pool, scope: ProjectScope, id: string, actualPence: number, usage?: RunUsage): Promise<boolean> {
  if (!validScope(scope) || !validUuid(scope.projectId) || typeof id !== "string" || !validUuid(id) ||
      !validAmount(actualPence, 0, 100_000_000)) return false
  // Match the receipt against its original reservation even if the operator has retired the connection.
  if (usage !== undefined && (!usage || typeof usage.model !== "string" || !/^[A-Za-z0-9][A-Za-z0-9._:/+-]{0,127}$/.test(usage.model) ||
      !validAmount(usage.inputTokens, 1, 1_048_576 + 512) || !validAmount(usage.outputTokens, 1, 2048) ||
      (usage.cachedTokens !== null && !validAmount(usage.cachedTokens, 0, usage.inputTokens)))) return false
  return withOrganisationWrite(pool, scope, async client => {
    const { rows } = await client.query<{ settled: boolean }>(
      "SELECT crossclause.settle_ai_run($1, $2, $3, $4, $5, $6, $7, $8) AS settled",
      [scope.organisationId, scope.projectId, id, actualPence, usage?.model ?? null, usage?.inputTokens ?? null,
        usage?.outputTokens ?? null, usage?.cachedTokens ?? null],
    )
    return rows[0]?.settled === true
  })
}
