// SPDX-License-Identifier: AGPL-3.0-only
import type { PoolClient } from "pg"

export type ScheduleLease = { id: string; version: number; monthlyPence: number }
export type StepLease = { ticket: string; index: number; factorConfirmed: boolean; schedule?: ScheduleLease }

// Settled calls replace their reservation, including when the actual cost was zero.
// A rule retains its identity across replacements and changes of conversation.
export async function scheduleCosts(client: PoolClient) {
  const { rows } = await client.query<{ id: string; spentPence: number; heldPence: number }>(`
    SELECT j.schedule_id AS id, coalesce(sum(r.actual_pence), 0)::int AS "spentPence",
      coalesce(sum(r.max_pence) FILTER (WHERE r.actual_pence IS NULL), 0)::int AS "heldPence"
    FROM crossclause.my_contract_calls() r JOIN crossclause.background_task j
      ON (j.project_id, j.contract_id) = (r.project_id, r.contract_id) AND r.request_id = ANY(j.request_ids)
    WHERE j.schedule_id IS NOT NULL
      AND r.reserved_at >= date_trunc('month', statement_timestamp(), 'UTC')
    GROUP BY j.schedule_id
  `)
  return new Map(rows.map(({ id, ...cost }) => [id, cost]))
}

export async function withinMonthlyLimit(client: PoolClient, rule: ScheduleLease, maxPence: number) {
  const cost = (await scheduleCosts(client)).get(rule.id)
  return maxPence + (cost?.spentPence ?? 0) + (cost?.heldPence ?? 0) <= rule.monthlyPence
}

// Serialise delegation against a concurrent foreground dispatch with the same
// preview. An old tab must not be able to bypass a pause or cancellation.
export async function lockApproval(client: PoolClient, id: string) {
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended('background-task:' || $1::uuid::text, 0))", [id])
}

// Keep the admission boundary in the same transaction as the budget reservation
// (or local result). Pausing before that boundary invalidates the worker ticket.
export async function admitCheck(client: PoolClient, id: string, lease?: StepLease, maxPence = 0) {
  if (!lease) {
    await lockApproval(client, id)
    const rows = await client.query("SELECT FROM crossclause.background_task WHERE job_id = $1", [id])
    return !rows.rowCount
  }
  if (lease.schedule) {
    const rule = await client.query(`
      SELECT FROM crossclause.agent_schedule WHERE schedule_id = $1 AND version = $2 AND enabled FOR UPDATE
    `, [lease.schedule.id, lease.schedule.version])
    if (!rule.rowCount || !await withinMonthlyLimit(client, lease.schedule, maxPence)) return false
  }
  const changed = await client.query(`
    UPDATE crossclause.background_task AS j
    SET state = 'running', updated_at = clock_timestamp(), claimed_at = clock_timestamp()
    WHERE j.job_id = $1 AND j.ticket = $2 AND j.done = $3 AND j.state = 'queued'
      AND j.expires_at > clock_timestamp() AND j.schedule_id IS NOT DISTINCT FROM $5::uuid
      AND EXISTS (SELECT FROM crossclause.organisation AS o
        WHERE o.organisation_id = j.organisation_id AND (NOT o.two_factor_required OR $4))
  `, [id, lease.ticket, lease.index, lease.factorConfirmed, lease.schedule?.id ?? null])
  return changed.rowCount === 1
}
