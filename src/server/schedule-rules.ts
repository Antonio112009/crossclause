// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import type { Pool, PoolClient } from "pg"
import { scheduleEligible, type ScheduleResult, type ScheduleSettings, type ScheduleSummary } from "../lib/agent-schedule.ts"
import type { ReviewPlanRequest } from "../lib/chat-review-plan.ts"
import { openEnvelope, sealEnvelope } from "./agent-envelope.ts"
import { scheduleCosts } from "./background-admission.ts"
import { documentConversationsEnabled } from "./chat-enabled.ts"
import { runChatReviewPlan } from "./chat-review-plan.ts"
import type { ContractScope } from "./contracts.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite, type OrganisationScope } from "./organisations.ts"

export type Rule = {
  id: string
  scope: ContractScope
  version: number
  factorConfirmed: boolean
  request: ReviewPlanRequest
  settings: ScheduleSettings
  destinations: string[]
}

export function nextScheduleTime(settings: ScheduleSettings, now: Date) {
  if (settings.frequency === "none") return null
  const result = new Date(now)
  const [hour, minute] = settings.time.split(":").map(Number)
  result.setUTCHours(hour, minute, 0, 0)
  if (settings.frequency === "weekly") {
    result.setUTCDate(result.getUTCDate() + (settings.weekday - result.getUTCDay() + 7) % 7)
  }
  if (result <= now) result.setUTCDate(result.getUTCDate() + (settings.frequency === "weekly" ? 7 : 1))
  return result
}

// Compare and advance timestamps on the same clock as the claim query.
export async function nextRun(client: PoolClient, settings: ScheduleSettings) {
  if (settings.frequency === "none") return null
  const { rows: [row] } = await client.query<{ now: Date }>("SELECT clock_timestamp() AS now")
  return nextScheduleTime(settings, row.now)
}

function validSettings(s: ScheduleSettings) {
  return s && typeof s === "object" && !Array.isArray(s) && Object.keys(s).length === 8 &&
    [0, 1, 5, 15, 60].includes(s.quietMinutes) && (s.quietMinutes > 0 || s.frequency !== "none") &&
    ["none", "daily", "weekly"].includes(s.frequency) &&
    typeof s.time === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(s.time) &&
    Number.isInteger(s.weekday) && s.weekday >= 1 && s.weekday <= 7 &&
    ["always", "above", "automatic"].includes(s.permission) &&
    [s.thresholdPence, s.runPence, s.monthlyPence].every(n => Number.isInteger(n) && n >= 0 && n <= 100_000_000) &&
    s.runPence <= s.monthlyPence && (s.permission !== "above" || s.thresholdPence <= s.runPence)
}

export const available = (scope: OrganisationScope) => documentConversationsEnabled() &&
  [scope.actorId, scope.organisationId].every(id => typeof id === "string" && validUuid(id))
export const validVersion = (v: number) => Number.isInteger(v) && v >= 1 && v < 2_147_483_647
export const changed = { status: "changed" } as const
export const denied = { status: "denied" } as const
export const clearPending = `pending_id = NULL, pending_revision = NULL, pending_reason = NULL,
  pending_max_pence = NULL, notice_at = NULL, read_at = NULL`

// The lock order is contract, rule, job. A call that crossed the admission
// boundary can still settle, but its successor must never run on old consent.
async function withdraw(client: PoolClient, id: string) {
  await client.query(`
    UPDATE crossclause.background_task SET updated_at = clock_timestamp(),
      state = CASE WHEN state IN ('queued','paused') THEN 'cancelled' ELSE 'cancelling' END,
      sealed = CASE WHEN state NOT IN ('queued','paused') THEN sealed END,
      ticket = CASE WHEN state NOT IN ('queued','paused') THEN ticket END,
      claimed_at = CASE WHEN state NOT IN ('queued','paused') THEN claimed_at END
    WHERE schedule_id = $1 AND sealed IS NOT NULL
  `, [id])
}

export async function saveAgentSchedule(pool: Pool, scope: ContractScope, secret: string, factorConfirmed: boolean,
  request: ReviewPlanRequest, approval: string, settings: ScheduleSettings, version: number, consent: boolean): Promise<ScheduleResult> {
  if (!available(scope) || !secret) return denied
  if (consent !== true || typeof factorConfirmed !== "boolean" || !validSettings(settings) ||
      !(version === 0 || validVersion(version)) || !request || !Array.isArray(request.steps) || !scheduleEligible(request)) {
    return { status: "invalid" }
  }
  const destinations: string[] = []
  const preview = await runChatReviewPlan(pool, scope, secret, request, { index: 0, approval }, "validate",
    value => destinations.push(value))
  if (preview.status !== "preview") {
    const { status } = preview
    return { status: status === "expired" || status === "invalid" || status === "denied" || status === "budget" ? status : "changed" }
  }
  return withOrganisationWrite(pool, scope, async client => {
    await client.query("SELECT pg_advisory_xact_lock_shared(hashtextextended('schedule-access:' || $1::uuid::text, 0))",
      [scope.organisationId])
    const context = [scope.organisationId, scope.projectId, scope.contractId, scope.actorId]
    const head = await client.query(`
      SELECT FROM crossclause.contract c JOIN crossclause.organisation o USING (organisation_id)
      WHERE (c.organisation_id, c.project_id, c.contract_id, c.head_revision) = ($1,$2,$3,$4)
        AND crossclause.can_edit_project($1,$2) AND ($5 OR NOT o.two_factor_required) FOR SHARE OF c
    `, [...context.slice(0, 3), request.revision, factorConfirmed])
    if (!head.rowCount) return changed
    const { rows: [row] } = await client.query<{ id: string; version: number }>(`
      SELECT schedule_id AS id, version FROM crossclause.agent_schedule
      WHERE (organisation_id, project_id, contract_id, actor_id) = ($1,$2,$3,$4) FOR UPDATE
    `, context)
    if ((row?.version ?? 0) !== version) return changed
    if (Date.parse(preview.expires) <= Date.now()) return { status: "expired" } as const
    const id = row?.id ?? randomUUID()
    const rule: Rule = { scope, id, request, destinations, settings, factorConfirmed, version: version + 1 }
    const values = [id, rule.version, request.conversation, sealEnvelope(secret, "agent-schedule", rule),
      settings.quietMinutes, await nextRun(client, settings)]
    if (row) {
      await client.query(`
        UPDATE crossclause.agent_schedule SET version = $2, conversation_id = $3, sealed = $4,
          quiet_minutes = $5, next_run = $6, enabled = true, edit_due = NULL, outcome = NULL,
          last_at = NULL, last_job = NULL, last_trigger = NULL, ticket = NULL, claimed_at = NULL, ${clearPending}
        WHERE schedule_id = $1
      `, values)
      await withdraw(client, id)
    } else {
      const created = await client.query(`
        INSERT INTO crossclause.agent_schedule (schedule_id, version, conversation_id, sealed, quiet_minutes,
          next_run, organisation_id, project_id, contract_id)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING
      `, [...values, ...context.slice(0, 3)])
      if (!created.rowCount) return changed
    }
    return { status: "saved", id } as const
  })
}

export async function disableAgentSchedule(pool: Pool, scope: OrganisationScope, id: string, version: number): Promise<ScheduleResult> {
  if (!available(scope) || !validUuid(id) || !validVersion(version)) return denied
  return withOrganisationWrite(pool, scope, async client => {
    const result = await client.query(`
      UPDATE crossclause.agent_schedule SET enabled = false, version = version + 1, outcome = 'disabled',
        next_run = NULL, edit_due = NULL, claimed_at = NULL, ticket = NULL, ${clearPending}
      WHERE schedule_id = $1 AND version = $2 AND enabled
    `, [id, version])
    if (!result.rowCount) return changed
    await withdraw(client, id)
    return { status: "disabled", id } as const
  })
}

export async function listAgentSchedules(pool: Pool, scope: OrganisationScope, secret: string): Promise<ScheduleSummary[]> {
  if (!available(scope) || !secret) return []
  return withOrganisationRead(pool, scope, async client => {
    type Summary = Omit<ScheduleSummary, "spentPence" | "heldPence" | "settings" | "request" | "nextRun" | "editDue" | "lastAt">
    const { rows } = await client.query<Summary & { sealed: Buffer; next_run: Date | null; edit_due: Date | null; last_at: Date | null }>(`
      SELECT s.schedule_id AS id, s.organisation_id AS "organisationId", s.project_id AS "projectId",
        s.contract_id AS "contractId", p.name AS project, c.title AS contract, c.head_revision AS revision,
        d.name AS session, s.version, s.enabled, s.sealed, s.next_run, s.edit_due, s.last_at, s.outcome,
        s.last_trigger AS "lastTrigger", s.last_job AS "lastJob",
        CASE WHEN s.pending_id IS NOT NULL THEN jsonb_build_object('id', s.pending_id, 'revision', s.pending_revision,
          'reason', s.pending_reason, 'maxPence', s.pending_max_pence) END AS pending
      FROM crossclause.agent_schedule s
      JOIN crossclause.document_conversation d USING (organisation_id, project_id, contract_id, actor_id, conversation_id)
      JOIN crossclause.contract c USING (organisation_id, project_id, contract_id)
      JOIN crossclause.project p USING (organisation_id, project_id)
      ORDER BY s.notice_at DESC NULLS LAST, s.enabled DESC, p.name, c.title, s.schedule_id
    `)
    if (!rows.length) return []
    const costs = await scheduleCosts(client)
    return rows.map(({ sealed, next_run, edit_due, last_at, ...item }) => {
      let content: Pick<ScheduleSummary, "settings" | "request"> = { settings: null, request: null }
      try {
        const { settings, request, id, scope: author } = openEnvelope<Rule>(secret, "agent-schedule", sealed)
        if (id === item.id && author.actorId === scope.actorId && author.organisationId === scope.organisationId &&
            author.contractId === item.contractId && author.projectId === item.projectId) content = { settings, request }
      } catch {
        // After a key rotation keep the reference and charges available for
        // withdrawal or replacement without trusting any unreadable inputs.
      }
      return { ...item, ...content, nextRun: next_run?.toISOString() ?? null,
        editDue: edit_due?.toISOString() ?? null, lastAt: last_at?.toISOString() ?? null,
        ...(costs.get(item.id) ?? { spentPence: 0, heldPence: 0 }) }
    })
  }, "snapshot")
}
