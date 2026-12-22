// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import type { Pool } from "pg"
import {
  checkDraftIntegrity, checkStarterSections, integrityReviewFindings, integrityRulesVersion,
  integrityScheduleLimit, parseIntegrityRulesVersion, type IntegrityRulesVersion, type RepeatedClauseNumber,
} from "../lib/draft-integrity.ts"
import { findStarterVersion } from "../lib/starter-templates.ts"
import { readContract, type ContractScope } from "./contracts.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite } from "./organisations.ts"
import { reportFailure } from "./diagnostics.ts"

export const integrityCheck = { clauses: 1, starter: 2 } as const
export const integrityRunHistoryLimit = 20

export function isPendingIntegrityRun(status: string): status is "queued" | "running" {
  return status === "queued" || status === "running"
}
// Index each rule version by the executor version that originally ran it.
const rulesByExecutor = [2, 2, 3, 4] as const satisfies readonly IntegrityRulesVersion[]
const integrityExecutorVersion = rulesByExecutor.length
const supportedExecutors = rulesByExecutor.map((_rules, index) => index + 1)
const storedScheduleFindingLimit = 25

type ScheduleInput = {
  linkId: string
  contractId: string | null
  snapshotId: string | null
  revision: number | null
  title: string | null
  name: string | null
}

type ScheduleResult = { linkId: string } & (
  | { status: "unavailable" | "failed" }
  | { status: "completed"; checkedClauses: number; findingCount: number
      findings: (Pick<ReturnType<typeof integrityReviewFindings>[number], "id" | "label" | "heading" | "clause"> & { fields?: string[]; numbering?: RepeatedClauseNumber })[] }
)

const scheduleInputsSql = `
  SELECT selected.id AS "linkId", target.contract_id AS "contractId", target.snapshot_id AS "snapshotId",
    target.revision, contract.title, target.name
  FROM unnest(job.schedule_links) AS selected(id)
  LEFT JOIN crossclause.snapshot_schedule_link AS link
    ON (link.organisation_id, link.project_id, link.agreement_contract_id, link.agreement_snapshot_id, link.link_id)
      = (job.organisation_id, job.project_id, job.contract_id, job.snapshot_id, selected.id)
  LEFT JOIN crossclause.contract_snapshot AS target
    ON (target.organisation_id, target.project_id, target.contract_id, target.snapshot_id)
      = (link.organisation_id, link.project_id, link.schedule_contract_id, link.schedule_snapshot_id)
  LEFT JOIN crossclause.contract
    ON (contract.organisation_id, contract.project_id, contract.contract_id)
      = (target.organisation_id, target.project_id, target.contract_id)
`

type RunResult = {
  checkedClauses: number | null
  starter: "checked" | "unavailable" | null
  starterGap?: "no-starter" | "version-unavailable"
  findings: ReturnType<typeof integrityReviewFindings>
  schedules?: ScheduleResult[]
}

export type IntegrityRun = {
  id: string
  checks: number
  status: "queued" | "running" | "completed" | "failed" | "cancelled"
  revision: number
  rulesVersion: number
  parametersVersion: number
  executorVersion: number
  retryOf: string | null
  retryOfSchedules: boolean
  retryable: boolean
  result: RunResult | null
  scheduleInputs: ScheduleInput[]
  requestedAt: Date
  updatedAt: Date
  requestedByMe: boolean
}

export function listIntegrityRuns(pool: Pool, scope: ContractScope, snapshotId: string) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<IntegrityRun>(`
      SELECT run_id AS id, checks, status, revision, rules_version AS "rulesVersion",
        parameters_version AS "parametersVersion", executor_version AS "executorVersion", result,
        retry_of AS "retryOf",
        EXISTS (
          SELECT FROM crossclause.integrity_run AS source
          WHERE (source.organisation_id, source.project_id, source.contract_id, source.run_id)
            = (job.organisation_id, job.project_id, job.contract_id, job.retry_of) AND source.status = 'completed'
        ) AS "retryOfSchedules",
        coalesce(rules_version = ($6::integer[])[executor_version], false)
          AND EXISTS (SELECT FROM crossclause.integrity_retry_scope(job.status, job.checks, job.schedule_links, job.result)) AS retryable,
        requested_at AS "requestedAt", updated_at AS "updatedAt", requester_id = $5 AS "requestedByMe",
        coalesce((SELECT jsonb_agg(input ORDER BY input.title, input.revision, input."linkId")
          FROM (${scheduleInputsSql}) AS input), '[]'::jsonb) AS "scheduleInputs"
      FROM crossclause.integrity_run AS job
      WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3 AND snapshot_id = $4
      ORDER BY requested_at DESC, run_id DESC LIMIT $7
    `, [scope.organisationId, scope.projectId, scope.contractId, snapshotId, scope.actorId, rulesByExecutor, integrityRunHistoryLimit])
    return rows
  })
}

export function integrityRunProgressChanged(pool: Pool, scope: ContractScope, snapshotId: string, expected: ReadonlyMap<string, string>) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<Pick<IntegrityRun, "id" | "status">>(`
      SELECT run_id AS id, status
      FROM crossclause.integrity_run
      WHERE (organisation_id, project_id, contract_id, snapshot_id) = ($1, $2, $3, $4)
        AND run_id = ANY ($5::uuid[])
    `, [scope.organisationId, scope.projectId, scope.contractId, snapshotId, Array.from(expected.keys())])
    if (rows.length !== expected.size) return null
    return rows.some(run => run.status !== expected.get(run.id))
  })
}

export function enqueueIntegrityRun(pool: Pool, scope: ContractScope, snapshotId: string, runId: string,
  checks: number, selectedSchedules: readonly string[] = []) {
  if (![snapshotId, runId, ...selectedSchedules].every(validUuid) || !Number.isInteger(checks) ||
    checks < 0 || checks > 3 || (!checks && !selectedSchedules.length) || selectedSchedules.length > integrityScheduleLimit) return null
  const scheduleLinks = [...new Set(selectedSchedules.map(id => id.toLowerCase()))].sort()
  const key = [scope.organisationId, scope.projectId, scope.contractId, snapshotId, runId, scope.actorId, checks]
  return withOrganisationWrite(pool, scope, async client => {
    const result = await client.query(`
      INSERT INTO crossclause.integrity_run
        (organisation_id, project_id, contract_id, snapshot_id, run_id, revision, requester_id, rules_version,
         executor_version, checks, schedule_links)
      SELECT organisation_id, project_id, contract_id, snapshot_id, $5, revision, $6, $8, $9, $7, $10
      FROM crossclause.contract_snapshot
      WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3 AND snapshot_id = $4
        AND crossclause.can_edit_project($1, $2)
        AND $10::uuid[] = ARRAY(
          SELECT link_id FROM crossclause.snapshot_schedule_link
          WHERE (organisation_id, project_id, agreement_contract_id, agreement_snapshot_id) = ($1, $2, $3, $4)
            AND removed_at IS NULL AND link_id = ANY($10::uuid[])
          ORDER BY link_id
        )
      ON CONFLICT DO NOTHING
    `, [...key, integrityRulesVersion, integrityExecutorVersion, scheduleLinks])
    if (result.rowCount) return true
    const prior = await client.query(`
      SELECT FROM crossclause.integrity_run
      WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3 AND snapshot_id = $4 AND run_id = $5
        AND requester_id = $6 AND checks = $7 AND schedule_links = $8::uuid[] AND crossclause.can_edit_project($1, $2)
    `, [...key, scheduleLinks])
    return Boolean(prior.rowCount)
  })
}

export function retryIntegrityRun(pool: Pool, scope: ContractScope, snapshotId: string, previousId: string, runId: string) {
  if (![snapshotId, previousId, runId].every(validUuid) || previousId.toLowerCase() === runId.toLowerCase()) return null
  const values = [scope.organisationId, scope.projectId, scope.contractId, snapshotId, previousId, runId,
    scope.actorId, rulesByExecutor]
  return withOrganisationWrite(pool, scope, async client => {
    const result = await client.query(`
      INSERT INTO crossclause.integrity_run
        (organisation_id, project_id, contract_id, snapshot_id, run_id, revision, requester_id,
         rules_version, executor_version, checks, retry_of, schedule_links)
      SELECT source.organisation_id, source.project_id, source.contract_id, source.snapshot_id, $6, source.revision, $7,
        source.rules_version, source.executor_version, retry.checks, source.run_id, retry.schedule_links
      FROM crossclause.integrity_run AS source
      CROSS JOIN LATERAL crossclause.integrity_retry_scope(source.status, source.checks, source.schedule_links, source.result) AS retry
      WHERE (source.organisation_id, source.project_id, source.contract_id, source.snapshot_id, source.run_id) = ($1, $2, $3, $4, $5)
        AND source.rules_version = ($8::integer[])[source.executor_version]
        AND crossclause.can_edit_project($1, $2)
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

type ClaimedRun = ContractScope & { revision: number; rulesVersion: number; checks: number; runId: string }

async function checkRunSchedules(pool: Pool, job: ClaimedRun, rulesVersion: IntegrityRulesVersion): Promise<ScheduleResult[]> {
  const inputs = await withOrganisationRead(pool, job, async client => {
    const { rows } = await client.query<ScheduleInput>(`
      SELECT input.*
      FROM crossclause.integrity_run AS job
      CROSS JOIN LATERAL (${scheduleInputsSql}) AS input
      WHERE (job.organisation_id, job.project_id, job.contract_id, job.run_id) = ($1, $2, $3, $4)
        AND crossclause.can_edit_project(job.organisation_id, job.project_id)
    `, [job.organisationId, job.projectId, job.contractId, job.runId])
    return rows
  })
  const results: ScheduleResult[] = []
  for (const { linkId, contractId, revision } of inputs) {
    if (!contractId || revision === null) {
      results.push({ linkId, status: "unavailable" })
      continue
    }
    try {
      const schedule = await readContract(pool, { ...job, contractId }, revision, { requireEdit: true })
      if (!schedule) {
        results.push({ linkId, status: "unavailable" })
        continue
      }
      const checked = checkDraftIntegrity(schedule.draft, rulesVersion)
      const findings = checked.findings.slice(0, storedScheduleFindingLimit)
      results.push({
        linkId, status: "completed", checkedClauses: checked.coveredClauses, findingCount: checked.findings.length,
        findings: integrityReviewFindings(findings, []).map(finding => ({
          id: finding.id, label: finding.label, heading: finding.heading, clause: finding.clause,
          ...(finding.kind === "unfilled-field" && { fields: finding.fields }),
          ...(finding.kind === "repeated-number" && { numbering: finding.numbering }),
        })),
      })
    } catch (error) {
      reportFailure("integrity-check", error)
      results.push({ linkId, status: "failed" })
    }
  }
  return results
}

export async function processIntegrityRun(pool: Pool) {
  const lease = randomUUID()
  const { rows: [job] } = await pool.query<ClaimedRun>(`
    SELECT organisation_id AS "organisationId", project_id AS "projectId", contract_id AS "contractId",
      requester_id AS "actorId", revision, rules_version AS "rulesVersion", checks, run_id AS "runId"
    FROM crossclause.claim_integrity_run_versions($1, $2::integer[])
  `, [lease, supportedExecutors])
  if (!job) return false

  const rulesVersion = parseIntegrityRulesVersion(job.rulesVersion)
  if (!rulesVersion) {
    await pool.query("SELECT crossclause.finish_integrity_run($1, 'failed', NULL)", [lease])
    return true
  }
  const contract = await readContract(pool, job, job.revision, { requireEdit: true })
  if (!contract) {
    await pool.query("SELECT crossclause.finish_integrity_run($1, 'cancelled', NULL)", [lease])
    return true
  }

  const clauses = job.checks & integrityCheck.clauses ? checkDraftIntegrity(contract.draft, rulesVersion) : null
  const starterRequested = Boolean(job.checks & integrityCheck.starter)
  const starter = starterRequested
    ? checkStarterSections(contract.draft, findStarterVersion(contract.starterId, contract.starterVersion))
    : null
  const schedules = await checkRunSchedules(pool, job, rulesVersion)
  const result: RunResult = {
    checkedClauses: clauses?.coveredClauses ?? null,
    starter: starter ? "checked" : starterRequested ? "unavailable" : null,
    ...(starterRequested && !starter && { starterGap: contract.starterId ? "version-unavailable" : "no-starter" }),
    findings: integrityReviewFindings(clauses?.findings ?? [], starter?.missing ?? []),
    ...(schedules.length > 0 && { schedules }),
  }
  const output = JSON.stringify(result)
  const finished = await withOrganisationWrite(pool, job, async client => {
    const { rows: [{ finished: accepted }] } = await client.query<{ finished: boolean }>(`
      SELECT CASE WHEN crossclause.can_edit_project($3, $4)
        THEN crossclause.finish_integrity_run($1, 'completed', $2::jsonb)
        ELSE crossclause.finish_integrity_run($1, 'cancelled', NULL)
      END AS finished
    `, [lease, output, job.organisationId, job.projectId])
    return accepted
  })
  if (!finished) await pool.query("SELECT crossclause.finish_integrity_run($1, 'failed', NULL)", [lease])
  return true
}
