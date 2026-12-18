// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import type { Pool } from "pg"
import { checkDraftIntegrity, checkStarterSections, integrityReviewFindings, integrityRulesVersion } from "../lib/draft-integrity.ts"
import { findStarterVersion } from "../lib/starter-templates.ts"
import { readContract, type ContractScope } from "./contracts.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite } from "./organisations.ts"

export const integrityCheck = { clauses: 1, starter: 2 } as const
const integrityExecutorVersion = 1

type RunResult = {
  checkedClauses: number | null
  starter: "checked" | "unavailable" | null
  starterGap?: "no-starter" | "version-unavailable"
  findings: ReturnType<typeof integrityReviewFindings>
}

export type IntegrityRun = {
  id: string
  checks: number
  status: "queued" | "running" | "completed" | "failed" | "cancelled"
  revision: number
  rulesVersion: number
  executorVersion: number
  retryOf: string | null
  retryable: boolean
  result: RunResult | null
  requestedAt: Date
  updatedAt: Date
  requestedByMe: boolean
}

export function listIntegrityRuns(pool: Pool, scope: ContractScope, snapshotId: string) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<IntegrityRun>(`
      SELECT run_id AS id, checks, status, revision, rules_version AS "rulesVersion",
        executor_version AS "executorVersion", result,
        retry_of AS "retryOf",
        status = 'failed' AND rules_version = $6 AND executor_version = $7 AS retryable,
        requested_at AS "requestedAt", updated_at AS "updatedAt", requester_id = $5 AS "requestedByMe"
      FROM crossclause.integrity_run
      WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3 AND snapshot_id = $4
      ORDER BY requested_at DESC, run_id DESC LIMIT 20
    `, [scope.organisationId, scope.projectId, scope.contractId, snapshotId, scope.actorId, integrityRulesVersion, integrityExecutorVersion])
    return rows
  })
}

export function enqueueIntegrityRun(pool: Pool, scope: ContractScope, snapshotId: string, runId: string, checks: number) {
  if (![snapshotId, runId].every(validUuid) || !Number.isInteger(checks) || checks < 1 || checks > 3) return null
  const values = [scope.organisationId, scope.projectId, scope.contractId, snapshotId, runId, scope.actorId, checks]
  return withOrganisationWrite(pool, scope, async client => {
    const result = await client.query(`
      INSERT INTO crossclause.integrity_run
        (organisation_id, project_id, contract_id, snapshot_id, run_id, revision, requester_id, rules_version, executor_version, checks)
      SELECT organisation_id, project_id, contract_id, snapshot_id, $5, revision, $6, $8, $9, $7
      FROM crossclause.contract_snapshot
      WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3 AND snapshot_id = $4
        AND crossclause.can_edit_project($1, $2)
      ON CONFLICT DO NOTHING
    `, [...values, integrityRulesVersion, integrityExecutorVersion])
    if (result.rowCount) return true
    const prior = await client.query(`
      SELECT FROM crossclause.integrity_run
      WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3 AND snapshot_id = $4 AND run_id = $5
        AND requester_id = $6 AND checks = $7 AND crossclause.can_edit_project($1, $2)
    `, values)
    return Boolean(prior.rowCount)
  })
}

export function retryIntegrityRun(pool: Pool, scope: ContractScope, snapshotId: string, previousId: string, runId: string) {
  if (![snapshotId, previousId, runId].every(validUuid) || previousId.toLowerCase() === runId.toLowerCase()) return null
  const values = [scope.organisationId, scope.projectId, scope.contractId, snapshotId, previousId, runId,
    scope.actorId, integrityRulesVersion, integrityExecutorVersion]
  return withOrganisationWrite(pool, scope, async client => {
    const result = await client.query(`
      INSERT INTO crossclause.integrity_run
        (organisation_id, project_id, contract_id, snapshot_id, run_id, revision, requester_id,
         rules_version, executor_version, checks, retry_of)
      SELECT organisation_id, project_id, contract_id, snapshot_id, $6, revision, $7,
        rules_version, executor_version, checks, run_id
      FROM crossclause.integrity_run
      WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3 AND snapshot_id = $4 AND run_id = $5
        AND status = 'failed' AND rules_version = $8 AND executor_version = $9 AND crossclause.can_edit_project($1, $2)
      ON CONFLICT DO NOTHING
    `, values)
    if (result.rowCount) return true
    const previouslyRetried = await client.query(`
      SELECT FROM crossclause.integrity_run
      WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3 AND snapshot_id = $4 AND retry_of = $5
        AND crossclause.can_edit_project($1, $2)
    `, values.slice(0, 5))
    return Boolean(previouslyRetried.rowCount)
  })
}

export function cancelIntegrityRun(pool: Pool, scope: ContractScope, snapshotId: string, runId: string) {
  if (![snapshotId, runId].every(validUuid)) return null
  return withOrganisationWrite(pool, scope, async client => {
    const { rows } = await client.query<{ status: IntegrityRun["status"] }>(`
      UPDATE crossclause.integrity_run SET status = 'cancelled', updated_at = clock_timestamp()
      WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3 AND snapshot_id = $4 AND run_id = $5
        AND requester_id = $6 AND status IN ('queued', 'running')
      RETURNING status
    `, [scope.organisationId, scope.projectId, scope.contractId, snapshotId, runId, scope.actorId])
    return rows.length > 0
  })
}

type ClaimedRun = ContractScope & { revision: number; rulesVersion: number; checks: number }

export async function processIntegrityRun(pool: Pool) {
  const lease = randomUUID()
  const { rows: [job] } = await pool.query<ClaimedRun>(`
    SELECT organisation_id AS "organisationId", project_id AS "projectId", contract_id AS "contractId",
      requester_id AS "actorId", revision, rules_version AS "rulesVersion", checks
    FROM crossclause.claim_integrity_run($1, $2)
  `, [lease, integrityExecutorVersion])
  if (!job) return false

  if (job.rulesVersion !== integrityRulesVersion) {
    await pool.query("SELECT crossclause.finish_integrity_run($1, 'failed', NULL)", [lease])
    return true
  }
  const contract = await readContract(pool, job, job.revision, { requireEdit: true })
  if (!contract) {
    await pool.query("SELECT crossclause.finish_integrity_run($1, 'cancelled', NULL)", [lease])
    return true
  }

  const clauses = job.checks & integrityCheck.clauses ? checkDraftIntegrity(contract.draft) : null
  const starterRequested = Boolean(job.checks & integrityCheck.starter)
  const starter = starterRequested
    ? checkStarterSections(contract.draft, findStarterVersion(contract.starterId, contract.starterVersion))
    : null
  const result: RunResult = {
    checkedClauses: clauses?.coveredClauses ?? null,
    starter: starter ? "checked" : starterRequested ? "unavailable" : null,
    ...(starterRequested && !starter && { starterGap: contract.starterId ? "version-unavailable" : "no-starter" }),
    findings: integrityReviewFindings(clauses?.findings ?? [], starter?.missing ?? []),
  }
  const output = JSON.stringify(result)
  const { rows: [{ finished }] } = await pool.query<{ finished: boolean }>(
    "SELECT crossclause.finish_integrity_run($1, 'completed', $2::jsonb) AS finished", [lease, output],
  )
  if (!finished) await pool.query("SELECT crossclause.finish_integrity_run($1, 'failed', NULL)", [lease])
  return true
}
