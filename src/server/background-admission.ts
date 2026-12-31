// SPDX-License-Identifier: AGPL-3.0-only
import type { PoolClient } from "pg"

export type StepLease = { ticket: string; index: number; factorConfirmed: boolean }

// Serialise delegation against a concurrent foreground dispatch with the same
// preview. An old tab must not be able to bypass a pause or cancellation.
export async function lockApproval(client: PoolClient, id: string) {
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended('background-task:' || $1::uuid::text, 0))", [id])
}

// Keep the admission boundary in the same transaction as the budget reservation
// (or local result). Pausing before that boundary invalidates the worker ticket.
export async function admitCheck(client: PoolClient, id: string, lease?: StepLease) {
  if (!lease) {
    await lockApproval(client, id)
    const rows = await client.query("SELECT FROM crossclause.background_task WHERE job_id = $1", [id])
    return !rows.rowCount
  }
  const changed = await client.query(`
    UPDATE crossclause.background_task AS j
    SET state = 'running', updated_at = clock_timestamp(), claimed_at = clock_timestamp()
    WHERE j.job_id = $1 AND j.ticket = $2 AND j.done = $3 AND j.state = 'queued'
      AND j.expires_at > clock_timestamp()
      AND EXISTS (SELECT FROM crossclause.organisation AS o
        WHERE o.organisation_id = j.organisation_id AND (NOT o.two_factor_required OR $4))
  `, [id, lease.ticket, lease.index, lease.factorConfirmed])
  return changed.rowCount === 1
}
