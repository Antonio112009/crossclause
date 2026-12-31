// SPDX-License-Identifier: AGPL-3.0-only
import type { PoolClient } from "pg"
import type { ChainPin, HistoryRun, TestChain, TestDefinition, TestRef } from "../lib/contract-tests.ts"
import { testSourcesCurrent } from "./contract-test-chain.ts"
import type { ContractScope } from "./contracts.ts"

export type RunRecord = {
  definition: TestDefinition
  before: ChainPin[]
  after: ChainPin[]
  chain: TestChain
  fingerprint: string
  evaluation?: HistoryRun["evaluation"]
}
type RunPins = Pick<RunRecord, "definition" | "before" | "after">
type LatestRun = {
  fingerprint: string
  version: number
  revision: number
  date: string
  ai: boolean
  lastAi?: { fingerprint: string; version: number }
}

const keys = ({ organisationId, projectId, contractId, actorId }: ContractScope) =>
  [organisationId, projectId, contractId, actorId]
const owner = "(organisation_id, project_id, contract_id, actor_id) = ($1, $2, $3, $4)"
const current = "(t.organisation_id, t.project_id, t.contract_id, t.actor_id, t.test_id, t.version) = ($1, $2, $3, $4, $5, $6)"
const slot = "(organisation_id, project_id, contract_id, actor_id, test_id, run_id)"

// Serialise rotation and explicit clearance, even if the caller already holds
// a shared lock on the checked version of the test.
export async function lockHistory(client: PoolClient, scope: ContractScope, test: TestRef) {
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended('test-runs:' || $1::uuid::text, 0))", [test.id])
  const result = await client.query(`SELECT FROM crossclause.contract_test t WHERE ${current} FOR SHARE`,
    [...keys(scope), test.id, test.version])
  return result.rowCount === 1
}

export async function appendTestRun(client: PoolClient, scope: ContractScope, test: TestRef, record: RunRecord): Promise<boolean> {
  if (!await lockHistory(client, scope, test)) return false
  const { before, after, fingerprint, evaluation } = record
  // A paid reply arrives outside the transaction that read its input.
  // Hold every current head through insertion, including linked schedules.
  if (evaluation) {
    const heads = await client.query(`
      SELECT FROM jsonb_to_recordset($2::jsonb) AS pin("projectId" uuid, "contractId" uuid, revision integer)
      JOIN crossclause.contract c ON (c.organisation_id, c.project_id, c.contract_id, c.head_revision)
        = ($1, pin."projectId", pin."contractId", pin.revision)
      FOR SHARE OF c
    `, [scope.organisationId, JSON.stringify(after)])
    if (heads.rowCount !== after.length) return false
  }
  if (!await testSourcesCurrent(client, scope, test, before, after, !!evaluation, record.chain)) return false
  const params = [...keys(scope), test.id]
  const { rowCount } = await client.query(`
    WITH saved AS (
      INSERT INTO crossclause.contract_test_run_slot (organisation_id, project_id, contract_id, test_id, ai)
      SELECT organisation_id, project_id, contract_id, test_id, $11::jsonb IS NOT NULL
      FROM crossclause.contract_test t WHERE ${current} AND t.definition = $7::jsonb AND t.pins = $8::jsonb
      RETURNING organisation_id, project_id, contract_id, test_id, run_id
    )
    INSERT INTO crossclause.contract_test_run (organisation_id, project_id, contract_id, test_id, run_id, version,
      definition, before_pins, after_pins, fingerprint, evaluation)
    SELECT organisation_id, project_id, contract_id, test_id, run_id, $6, $7, $8, $9, $10, $11 FROM saved
  `, [...params, test.version, JSON.stringify(record.definition), JSON.stringify(before), JSON.stringify(after),
    fingerprint, evaluation ? JSON.stringify(evaluation) : null])
  if (!rowCount) return false
  await client.query(`
    DELETE FROM crossclause.contract_test_run_slot WHERE ${owner} AND test_id = $5 AND run_id IN (
      SELECT run_id FROM crossclause.contract_test_run_slot
      WHERE ${owner} AND test_id = $5 ORDER BY position DESC OFFSET 20
    )
  `, params)
  return true
}

export async function clearTestHistory(client: PoolClient, scope: ContractScope, test: TestRef): Promise<boolean> {
  if (!await lockHistory(client, scope, test)) return false
  await client.query(`DELETE FROM crossclause.contract_test_run_slot WHERE ${owner} AND test_id = $5`,
    [...keys(scope), test.id])
  return true
}

export async function listTestRuns(client: PoolClient, scope: ContractScope, test: TestRef): Promise<HistoryRun[] | null> {
  type Row = Omit<HistoryRun, "date" | "evaluation"> & { date: Date; evaluation: HistoryRun["evaluation"] | null }
  const { rows } = await client.query<Row>(`
    SELECT r.run_id AS id, r.recorded_at AS date, r.version, r.revision, r.definition, r.evaluation
    FROM crossclause.contract_test t
    LEFT JOIN crossclause.contract_test_run_slot s USING (organisation_id, project_id, contract_id, actor_id, test_id)
    LEFT JOIN crossclause.contract_test_run r USING ${slot}
    WHERE ${current} ORDER BY s.position DESC
  `, [...keys(scope), test.id, test.version])
  if (!rows.length) return null
  return rows.flatMap(({ id, date, version, revision, definition, evaluation }) =>
    id ? [{ id, date: date.toISOString(), version, revision, definition, ...(evaluation && { evaluation }) }] : [])
}

export async function readRunPins(client: PoolClient, scope: ContractScope, test: TestRef, id: string): Promise<RunPins | null> {
  const { rows } = await client.query<RunPins>(`
    SELECT r.definition, r.before_pins AS "before", r.after_pins AS "after"
    FROM crossclause.contract_test t JOIN crossclause.contract_test_run r
      USING (organisation_id, project_id, contract_id, actor_id, test_id)
    WHERE ${current} AND r.run_id = $7
  `, [...keys(scope), test.id, test.version, id])
  return rows[0] ?? null
}

// Find the latest local and model slots before applying the stricter source
// policy. A hidden latest result must never make an older one seem current.
export async function latestTestRuns(client: PoolClient, scope: ContractScope): Promise<Map<string, LatestRun>> {
  const { rows } = await client.query<{
    id: string; ai: boolean; fingerprint: string | null; version: number | null; revision: number | null; date: Date | null
  }>(`
    WITH recent AS MATERIALIZED (
      SELECT DISTINCT ON (test_id, ai) * FROM crossclause.contract_test_run_slot
      WHERE ${owner} ORDER BY test_id, ai, position DESC
    )
    SELECT s.test_id AS id, s.ai, r.fingerprint, r.version, r.revision, r.recorded_at AS date
    FROM recent s LEFT JOIN crossclause.contract_test_run r USING ${slot} ORDER BY s.position DESC
  `, keys(scope))
  const latest = new Map<string, LatestRun>()
  for (const row of rows) {
    const fingerprint = row.fingerprint ?? ""
    const version = row.version ?? 0
    const item = latest.get(row.id) ?? {
      fingerprint, version, revision: row.revision ?? 0, date: row.date?.toISOString() ?? "", ai: !!row.fingerprint && row.ai,
    }
    if (row.ai) item.lastAi = { fingerprint, version }
    latest.set(row.id, item)
  }
  return latest
}
