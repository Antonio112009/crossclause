// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool, PoolClient } from "pg"
import type { SchedulePreview, ScheduleReason, ScheduleResult, ScheduleTrigger } from "../lib/agent-schedule.ts"
import type { PlanPreview } from "../lib/chat-review-plan.ts"
import { openEnvelope, sealEnvelope } from "./agent-envelope.ts"
import { withinMonthlyLimit } from "./background-admission.ts"
import { enqueueBackgroundTask } from "./background-task.ts"
import { documentConversationsEnabled } from "./chat-enabled.ts"
import { runChatReviewPlan } from "./chat-review-plan.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite, type OrganisationScope } from "./organisations.ts"
import { available, changed, clearPending, denied, nextRun, validVersion, type Rule } from "./schedule-rules.ts"

export { disableAgentSchedule, listAgentSchedules, saveAgentSchedule } from "./schedule-rules.ts"

type Occurrence = {
  rule: Rule
  revision: number
  trigger: ScheduleTrigger
  ticket: string | null
  pendingId: string | null
}
type Decision = { pendingId: string; approval: string }
const uuid = (value: unknown) => typeof value === "string" && validUuid(value)
const budget = { status: "budget" } as const

async function load(pool: Pool, scope: OrganisationScope, secret: string, id: string, version: number,
  occurrence?: { pendingId: string } | { ticket: string }): Promise<Occurrence | null> {
  if (!secret || !available(scope) || !uuid(id) || !validVersion(version)) return null
  return withOrganisationRead(pool, scope, async client => {
    const { rows: [row] } = await client.query(`
      SELECT s.*, c.head_revision, o.two_factor_required,
        CASE WHEN edit_due IS NULL THEN 'timer'
          WHEN next_run <= statement_timestamp() THEN 'both' ELSE 'edit' END AS trigger
      FROM crossclause.agent_schedule s
      JOIN crossclause.contract c USING (organisation_id, project_id, contract_id)
      JOIN crossclause.organisation o USING (organisation_id)
      WHERE schedule_id = $1 AND version = $2
    `, [id, version])
    if (!row) return null
    const rule = openEnvelope<Rule>(secret, "agent-schedule", row.sealed)
    if (rule.id !== id || rule.scope.actorId !== scope.actorId || rule.scope.organisationId !== scope.organisationId ||
      rule.scope.projectId !== row.project_id || rule.scope.contractId !== row.contract_id ||
      rule.request.conversation !== row.conversation_id) return null
    if (occurrence) {
      if (!row.enabled || rule.version !== version || (row.two_factor_required && !rule.factorConfirmed)) return null
      if ("ticket" in occurrence ? occurrence.ticket !== row.ticket :
        !uuid(occurrence.pendingId) || occurrence.pendingId !== row.pending_id || row.pending_revision !== row.head_revision) return null
    }
    return { rule, revision: row.head_revision, trigger: row.pending_id ? row.last_trigger : row.trigger,
      pendingId: row.pending_id, ticket: row.ticket }
  })
}

const currentRequest = ({ rule, revision }: Occurrence) => ({ ...rule.request, revision })
const allowance = ({ id, version, settings }: Rule) => ({ id, version, monthlyPence: settings.monthlyPence })
async function fits(client: PoolClient, rule: Rule, price: number) {
  return price <= rule.settings.runPence && await withinMonthlyLimit(client, allowance(rule), price)
}

async function price(pool: Pool, secret: string, item: Occurrence, edit: boolean): Promise<SchedulePreview> {
  const { rule } = item
  const request = currentRequest(item)
  const destinations: string[] = []
  const quote = await runChatReviewPlan(pool, rule.scope, secret, request, undefined, undefined,
    value => destinations.push(value))
  if (quote.status !== "preview") {
    if (quote.status === "budget") return budget
    if (quote.status === "denied" || quote.status === "stale") return changed
    return { status: "unavailable" }
  }
  if (!edit && JSON.stringify(rule.destinations) !== JSON.stringify(destinations)) return changed
  return { status: "preview", request, quote }
}

export async function previewAgentSchedule(pool: Pool, scope: OrganisationScope, secret: string, id: string,
  version: number, pendingId?: string): Promise<SchedulePreview> {
  const item = await load(pool, scope, secret, id, version, pendingId === undefined ? undefined : { pendingId })
  if (!item) return changed
  const preview = await price(pool, secret, item, pendingId === undefined)
  if (pendingId === undefined || preview.status !== "preview") return preview
  if (!await withOrganisationRead(pool, scope, client => fits(client, item.rule, preview.quote.maxPence))) return budget
  // Do not expose a standalone chat approval. It must expire with this
  // occurrence even when another tab has the exact same document open.
  preview.quote.approval = sealEnvelope(secret, "schedule-decision", {
    pendingId, approval: preview.quote.approval,
  }).toString("base64url")
  return preview
}

// Serialise all decisions against withdrawal, other workers and newer edits.
// A token is valid for either the initial claim or the pending inbox item.
async function lock(client: PoolClient, item: Occurrence) {
  const { rule, pendingId, ticket } = item
  const result = await client.query(`
    SELECT FROM crossclause.agent_schedule
    WHERE schedule_id = $1 AND version = $2 AND enabled AND
      (ticket = $3 OR (pending_id = $4 AND pending_revision = $5)) FOR UPDATE
  `, [rule.id, rule.version, ticket, pendingId, item.revision])
  return result.rowCount === 1
}

async function finish(client: PoolClient, item: Occurrence, jobId: string | null) {
  await client.query(`
    UPDATE crossclause.agent_schedule SET
      next_run = $2, edit_due = NULL, ticket = NULL, claimed_at = NULL, ${clearPending},
      last_at = clock_timestamp(), last_trigger = $3, last_job = coalesce($4, last_job),
      outcome = CASE WHEN $4::uuid IS NULL THEN 'skipped' ELSE 'queued' END
    WHERE schedule_id = $1
  `, [item.rule.id, await nextRun(client, item.rule.settings), item.trigger, jobId])
}

async function queue(pool: Pool, secret: string, item: Occurrence, approval: string): Promise<ScheduleResult> {
  const { rule } = item
  const result = await enqueueBackgroundTask(pool, rule.scope, secret, rule.factorConfirmed,
    { request: currentRequest(item), approval }, {
      rule: allowance(rule),
      async check(client, maxPence) {
        if (!await lock(client, item)) return "stale"
        if (!await fits(client, rule, maxPence)) return "budget"
      },
      consume: (client, jobId) => finish(client, item, jobId),
    })
  if (result.status === "queued") return result
  if (result.status === "budget") return budget
  if (result.status === "expired") return { status: "expired" }
  return changed
}

export async function decideAgentSchedule(pool: Pool, scope: OrganisationScope, secret: string, id: string,
  version: number, pendingId: string, approval: string | null): Promise<ScheduleResult> {
  const item = await load(pool, scope, secret, id, version, { pendingId })
  if (!item) return changed
  if (approval === null) {
    return withOrganisationWrite(pool, scope, async client => {
      if (!await lock(client, item)) return changed
      await finish(client, item, null)
      return { status: "skipped", id } as const
    })
  }
  if (typeof approval !== "string" || approval.length > 1024) return denied
  let decision: Decision
  try {
    decision = openEnvelope<Decision>(secret, "schedule-decision", Buffer.from(approval, "base64url"))
  } catch {
    return denied
  }
  if (decision.pendingId !== pendingId) return changed
  return queue(pool, secret, item, decision.approval)
}

async function prompt(pool: Pool, item: Occurrence, reason: ScheduleReason, maxPence: number | null) {
  const { rule, trigger } = item
  return withOrganisationWrite(pool, rule.scope, async client => {
    if (!await lock(client, item)) return false
    await client.query(`
      UPDATE crossclause.agent_schedule SET ticket = NULL, claimed_at = NULL, edit_due = NULL, next_run = $2,
        pending_id = gen_random_uuid(), pending_revision = $3, pending_reason = $4, pending_max_pence = $5,
        notice_at = clock_timestamp(), read_at = NULL, last_at = clock_timestamp(), last_trigger = $6,
        outcome = CASE WHEN $4 IN ('permission','threshold') THEN 'pending' ELSE 'blocked' END
      WHERE schedule_id = $1
    `, [rule.id, await nextRun(client, rule.settings), item.revision, reason, maxPence, trigger])
    return true
  })
}

async function permission(pool: Pool, rule: Rule, quote: PlanPreview): Promise<ScheduleReason | undefined> {
  if (!await withOrganisationRead(pool, rule.scope, client => fits(client, rule, quote.maxPence))) return "budget"
  if (rule.settings.permission === "always") return "permission"
  if (rule.settings.permission === "above" && quote.maxPence > rule.settings.thresholdPence) return "threshold"
}

// Claims never call a provider. Only an ordinary job with a fresh signed
// quote can cross the admission boundary in the background worker.
export async function processSchedule(pool: Pool, secret: string) {
  if (!secret || !documentConversationsEnabled()) return false
  const { rows: [claim] } = await pool.query<{ payload: Buffer; lease: string }>("SELECT * FROM crossclause.claim_agent_schedule()")
  if (!claim) return false
  let item: Occurrence | null = null
  try {
    const { scope, id, version } = openEnvelope<Rule>(secret, "agent-schedule", claim.payload)
    item = await load(pool, scope, secret, id, version, { ticket: claim.lease })
    if (item) {
      const preview = await price(pool, secret, item, false)
      let reason: ScheduleReason
      let estimate: number | null = null
      if (preview.status === "preview") {
        estimate = preview.quote.maxPence
        const ask = await permission(pool, item.rule, preview.quote)
        if (ask) reason = ask
        else {
          const result = await queue(pool, secret, item, preview.quote.approval)
          if (result.status === "queued") return true
          reason = result.status === "budget" ? "budget" : "changed"
        }
      } else {
        reason = preview.status === "budget" || preview.status === "changed" ? preview.status : "unavailable"
      }
      if (await prompt(pool, item, reason, estimate)) return true
    }
  } catch {
    // A transient pricing failure should be visible to the author. An
    // already-consumed ticket cannot create a second decision or dispatch.
    if (item && await prompt(pool, item, "unavailable", null).catch(() => false)) return true
  }
  await pool.query("SELECT crossclause.stop_schedule_ticket($1)", [claim.lease])
  return true
}
