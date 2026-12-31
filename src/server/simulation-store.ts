// SPDX-License-Identifier: AGPL-3.0-only
import { isDeepStrictEqual } from "node:util"
import type { Pool, PoolClient } from "pg"
import { committedPence, type Simulation } from "../lib/simulation.ts"
import { prepareAiReservation, type RunRequest } from "./ai-policy.ts"
import type { ContractScope } from "./contracts.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite } from "./organisations.ts"

const conversationFilter = "(organisation_id, project_id, contract_id, actor_id, conversation_id) = ($1, $2, $3, $4, $5)"
const simulationFilter = conversationFilter + " AND simulation_id = $6"
type State = { state: Simulation }
type Admission = "reserved" | "budget" | "stale" | "denied"

export type SimulationHead = { contractCreated: string; expires: number }

// A standalone dispute can continue on its pinned revision. A stage in a
// review plan must still match the current agreement when funds are reserved.
async function currentHead(client: PoolClient, scope: ContractScope, revision: number, plan?: SimulationHead) {
  const head = await client.query(`
    SELECT FROM crossclause.contract
    WHERE (organisation_id, project_id, contract_id, head_revision) = ($1, $2, $3, $4)
      AND ($5::text IS NULL OR extract(epoch FROM created_at)::text = $5)
      AND crossclause.can_edit_project($1, $2)
    FOR UPDATE
  `, [scope.organisationId, scope.projectId, scope.contractId, revision, plan?.contractCreated ?? null])
  return head.rowCount === 1 && (!plan || plan.expires > Date.now())
}

function keys(scope: ContractScope, conversation: string, ...ids: string[]) {
  const values = [scope.organisationId, scope.projectId, scope.contractId, scope.actorId, conversation, ...ids]
  return values.every(value => typeof value === "string" && validUuid(value)) ? values : null
}

// Use the same transaction lock as policy changes, revocations and budget
// reservations. Read the current permission in a fresh statement after waiting.
async function lockGrant(client: PoolClient, scope: ContractScope, version: number | null) {
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended('organisation-member-revocation:' || $1::uuid::text, 0))",
    [scope.organisationId])
  const { rows } = await client.query<{ runPence: number }>(`
    SELECT run_pence AS "runPence" FROM crossclause.project_ai_policy($1, $2)
    WHERE ($3::integer IS NULL OR version = $3)
      AND 'review' = ANY(purposes) AND fields @> ARRAY['question', 'document', 'history']
  `, [scope.organisationId, scope.projectId, version])
  return rows[0]
}

export async function listSimulationRuns(pool: Pool, scope: ContractScope, conversation: string): Promise<Simulation[]> {
  const values = keys(scope, conversation)
  if (!values) return []
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<State>(`
      SELECT state FROM crossclause.dispute_simulation WHERE ${conversationFilter}
      ORDER BY started_at DESC, simulation_id DESC
    `, values)
    return reconcile(client, values, rows.map(row => row.state))
  })
}

async function load(client: PoolClient, values: string[]) {
  const { rows } = await client.query<State>(`SELECT state FROM crossclause.dispute_simulation WHERE ${simulationFilter}`, values)
  return rows[0]?.state ?? null
}

export async function readSimulationRun(pool: Pool, scope: ContractScope, conversation: string, id: string): Promise<Simulation | null> {
  const values = keys(scope, conversation, id)
  if (!values) return null
  return withOrganisationRead(pool, scope, async client => {
    const stored = await load(client, values)
    return stored && (await reconcile(client, values, [stored]))[0]
  })
}

export async function createSimulationRun(pool: Pool, scope: ContractScope, conversation: string, run: Simulation,
  grant: number, plan?: SimulationHead): Promise<boolean> {
  const values = keys(scope, conversation, run.id)
  if (!values || !Number.isInteger(grant) || run.version !== 1 || run.charges.length || run.statements.length ||
      run.stopped !== undefined || run.pendingUntil !== undefined || run.assessment !== undefined) return false
  return withOrganisationWrite(pool, scope, async client => {
    if (!await lockGrant(client, scope, grant)) return false
    if (!await currentHead(client, scope, run.revision, plan)) return false
    const inserted = await client.query(`
      INSERT INTO crossclause.dispute_simulation
        (organisation_id, project_id, contract_id, conversation_id, simulation_id, revision, state)
      SELECT organisation_id, project_id, contract_id, conversation_id, $6, $7, $8::jsonb
      FROM crossclause.document_conversation WHERE ${conversationFilter}
      ON CONFLICT DO NOTHING
    `, [...values, run.revision, JSON.stringify(run)])
    return inserted.rowCount === 1
  })
}

// No dispatch or refund on recovery. A later stop or freshly approved stage
// persists the uncertain charges and advances the version in the same write.
export function recoverSimulationRun(run: Simulation): Simulation {
  const { pendingUntil, ...rest } = run
  if (pendingUntil === undefined || pendingUntil > Date.now()) return run
  return { ...rest, charges: run.charges.map(charge => charge.status === "pending" ? { ...charge, status: "uncertain" } : charge) }
}

async function reconcile(client: PoolClient, values: string[], stored: Simulation[]) {
  const runs = stored.map(recoverSimulationRun)
  if (!runs.some(run => run.charges.some(charge => charge.status === "uncertain"))) return runs
  const { rows } = await client.query<{ request_id: string; actual_pence: number }>(
    "SELECT * FROM crossclause.simulation_receipts($1, $2, $3, $4)", [values[0], values[1], values[2], values[4]])
  const paid = new Map(rows.map(row => [row.request_id, row.actual_pence]))
  return runs.map(run => ({ ...run, charges: run.charges.map(charge => {
    const pence = paid.get(charge.id)
    return pence !== undefined && charge.status === "uncertain"
      ? { ...charge, status: "withheld" as const, pence } : charge
  }) }))
}

async function replace(client: PoolClient, values: string[], previous: Simulation, next: Simulation) {
  if (next.version !== previous.version + 1 || next.id !== previous.id || next.revision !== previous.revision ||
      next.focusLabel !== previous.focusLabel || !isDeepStrictEqual(next.setup, previous.setup)) return false
  const result = await client.query(`
    UPDATE crossclause.dispute_simulation SET state = $8::jsonb
    WHERE ${simulationFilter} AND state = $7::jsonb
  `, [...values, JSON.stringify(previous), JSON.stringify(next)])
  return result.rowCount === 1
}

export async function stopSimulationRun(pool: Pool, scope: ContractScope, conversation: string, id: string,
  version: number): Promise<Simulation | null> {
  const values = keys(scope, conversation, id)
  if (!values) return null
  return withOrganisationWrite(pool, scope, async client => {
    if (!await lockGrant(client, scope, null)) return null
    const stored = await load(client, values)
    if (!stored || stored.version !== version || stored.assessment || stored.stopped) return null
    const [run] = await reconcile(client, values, [stored])
    if (run.pendingUntil !== undefined) return null
    const stopped = { ...run, stopped: true, version: version + 1 }
    return await replace(client, values, stored, stopped) ? stopped : null
  })
}

export async function reserveSimulationStage(pool: Pool, scope: ContractScope, conversation: string, run: Simulation,
  pending: Simulation, requests: RunRequest[], plan?: SimulationHead): Promise<Admission> {
  const values = keys(scope, conversation, run.id)
  if (!values || !requests.length || requests.length > 2 || !Number.isSafeInteger(pending.pendingUntil) ||
      pending.stopped || pending.assessment || pending.charges.length !== run.charges.length + requests.length ||
      !isDeepStrictEqual(run.charges, pending.charges.slice(0, run.charges.length))) return "denied"
  const charges = pending.charges.slice(run.charges.length)
  const version = requests[0].version
  const reservations = requests.map(request => {
    const charge = charges.find(item => item.id === request.id)
    if (!charge || charge.status !== "pending" || charge.pence !== undefined || request.maxPence !== charge.maxPence ||
        request.version !== version || request.purpose !== "review" || request.details?.contractId !== scope.contractId ||
        request.details.model !== charge.model) return null
    return prepareAiReservation(scope, request)
  })
  return withOrganisationWrite<Admission>(pool, scope, async client => {
    const grant = await lockGrant(client, scope, version)
    if (!grant) return "denied"
    if (plan && !await currentHead(client, scope, run.revision, plan)) return "stale"
    const stored = await load(client, values)
    if (!stored) return "denied"
    if (stored.stopped || stored.assessment || run.pendingUntil !== undefined ||
        !isDeepStrictEqual((await reconcile(client, values, [stored]))[0], run)) return "stale"
    if (committedPence(pending) > grant.runPence) return "budget"

    // Logical refusals return statuses. Roll back the state and any earlier
    // reservations in this stage instead of committing a half-funded round.
    await client.query("SAVEPOINT simulation_stage")
    if (!await replace(client, values, stored, pending)) return "stale"
    for (const reserve of reservations) {
      const result = reserve ? await reserve(client) : "denied"
      if (result !== "reserved") {
        await client.query("ROLLBACK TO SAVEPOINT simulation_stage")
        return result === "duplicate" ? "stale" : result
      }
    }
    return "reserved"
  })
}

export async function finishSimulationStage(pool: Pool, scope: ContractScope, conversation: string, pending: Simulation,
  finished: Simulation, grant: number): Promise<boolean> {
  const values = keys(scope, conversation, pending.id)
  if (!values || !Number.isInteger(grant) || pending.pendingUntil === undefined || finished.pendingUntil !== undefined ||
      finished.stopped || finished.charges.some(charge => charge.status === "pending")) return false
  return withOrganisationWrite(pool, scope, async client => {
    if (!await lockGrant(client, scope, grant)) return false
    return replace(client, values, pending, finished)
  })
}
