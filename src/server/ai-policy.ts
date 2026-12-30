// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import {
  aiFields, aiProviders, aiPurposes, disabledAiPolicy, parseAiPolicy,
  type AiField, type AiPolicy, type AiProvider, type AiPurpose,
} from "../lib/ai-policy.ts"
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

const limits = `provider, purposes, fields, max_bytes AS "maxBytes", retention_days AS "retentionDays",
  monthly_pence AS "monthlyPence", run_pence AS "runPence"`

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
    const { rows: [row] } = await client.query<AiPolicy & { version: number | null; reservedPence: number; spentPence: number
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
    const policy = version === null ? disabledAiPolicy() : parseAiPolicy(settings)
    if (!policy) return null
    return { version: version ?? 0, policy, reservedPence, spentPence,
      history: (history ?? []).map(entry => ({ ...entry, recordedAt: new Date(entry.recordedAt) })) }
  })
}

export async function saveAiPolicy(pool: Pool, scope: OrganisationScope, version: number, policy: AiPolicy): Promise<boolean> {
  const next = parseAiPolicy(policy)
  if (!validScope(scope) || !next || !validAmount(version, 0, 2_147_483_646)) return false
  return withOrganisationWrite(pool, scope, async client => {
    const { rows } = await client.query<{ saved: boolean }>(
      "SELECT crossclause.save_ai_policy($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) AS saved",
      [scope.organisationId, version, next.enabled, next.provider, next.purposes, next.projectIds, next.fields,
        next.maxBytes, next.retentionDays, next.monthlyPence, next.runPence],
    )
    return rows[0]?.saved === true
  })
}

export async function readProjectAiPolicy(pool: Pool, scope: ProjectScope): Promise<{ version: number; policy: AiPolicy } | null> {
  if (!validScope(scope) || !validUuid(scope.projectId)) return null
  return withOrganisationRead(pool, scope, async client => {
    const { rows: [row] } = await client.query<AiPolicy & { version: number }>(`
      SELECT version, true AS enabled, ARRAY[$2::uuid] AS "projectIds", ${limits}
      FROM crossclause.project_ai_policy($1, $2)
    `, [scope.organisationId, scope.projectId])
    if (!row) return null
    const { version, ...settings } = row
    const policy = parseAiPolicy(settings)
    return policy ? { version, policy } : null
  })
}

type RunRequest = {
  id: string
  version: number
  provider: AiProvider
  purpose: AiPurpose
  fields: AiField[]
  bytes: number
  retentionDays: number | null
  maxPence: number | null
}
type Admission = "reserved" | "denied" | "budget" | "duplicate"

export async function reserveAiRun(pool: Pool, scope: ProjectScope, input: RunRequest): Promise<Admission> {
  if (!validScope(scope) || !validUuid(scope.projectId) || !input || typeof input.id !== "string" || !validUuid(input.id) ||
      !validAmount(input.version, 1, 2_147_483_647) || !aiProviders.includes(input.provider) || !aiPurposes.includes(input.purpose) ||
      !Array.isArray(input.fields) || !input.fields.includes("question") || input.fields.some(field => !aiFields.includes(field)) ||
      new Set(input.fields).size !== input.fields.length || !validAmount(input.bytes, 1, 1_048_576) ||
      !validAmount(input.retentionDays, 0, 365) || !validAmount(input.maxPence, 0, 2_147_483_647)) return "denied"
  return withOrganisationWrite(pool, scope, async client => {
    const { rows } = await client.query<{ result: Admission }>(
      "SELECT crossclause.reserve_ai_run($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) AS result",
      [scope.organisationId, scope.projectId, input.id, input.version, input.provider, input.purpose, input.fields,
        input.bytes, input.retentionDays, input.maxPence],
    )
    return rows[0]?.result ?? "denied"
  })
}

export async function settleAiRun(pool: Pool, scope: ProjectScope, id: string, actualPence: number): Promise<boolean> {
  if (!validScope(scope) || !validUuid(scope.projectId) || typeof id !== "string" || !validUuid(id) ||
      !validAmount(actualPence, 0, 100_000_000)) return false
  return withOrganisationWrite(pool, scope, async client => {
    const { rows } = await client.query<{ settled: boolean }>(
      "SELECT crossclause.settle_ai_run($1, $2, $3, $4) AS settled",
      [scope.organisationId, scope.projectId, id, actualPence],
    )
    return rows[0]?.settled === true
  })
}
