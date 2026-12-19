// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { validUuid, withOrganisationRead, withOrganisationWrite } from "./organisations.ts"
import type { ProjectScope } from "./projects.ts"

type RunReference = { contractId: string; runId: string }
export type IntegrityDeletionSelection = RunReference & { policyVersion: number; holdVersion: number }

type DeletionCandidate = IntegrityDeletionSelection & {
  contractTitle: string
  snapshotName: string
  revision: number
  completedAt: Date
  retryCount: string
  requestedAt: Date | null
  requestId: string | null
  author: string | null
}

const reviewPageSize = 25

export function integrityDeletionCursor(value: string | undefined) {
  if (value === undefined) return null
  const parts = value.split(".")
  return parts.length === 2 && parts.every(validUuid) ? { contractId: parts[0], runId: parts[1] } : null
}

export function listIntegrityDeletionCandidates(pool: Pool, scope: ProjectScope, after: RunReference | null) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<DeletionCandidate>(`
      SELECT candidate.contract_id AS "contractId", candidate.run_id AS "runId", contract.title AS "contractTitle",
        snapshot.name AS "snapshotName", candidate.revision, candidate.completed_at AS "completedAt",
        candidate.policy_version AS "policyVersion", candidate.hold_version AS "holdVersion",
        request.recorded_at AS "requestedAt", request.request_id AS "requestId", request.author_name AS author,
        (SELECT count(*)::text FROM crossclause.integrity_run AS retry
          WHERE (retry.organisation_id, retry.project_id, retry.contract_id, retry.retry_of) =
            (candidate.organisation_id, candidate.project_id, candidate.contract_id, candidate.run_id)) AS "retryCount"
      FROM crossclause.integrity_deletion_candidate AS candidate
      JOIN crossclause.contract AS contract USING (organisation_id, project_id, contract_id)
      JOIN crossclause.contract_snapshot AS snapshot USING (organisation_id, project_id, contract_id, snapshot_id)
      LEFT JOIN crossclause.integrity_deletion_request AS request
        USING (organisation_id, project_id, contract_id, run_id, policy_version, hold_version)
      WHERE candidate.organisation_id = $1 AND candidate.project_id = $2
        AND ($3::uuid IS NULL OR (candidate.contract_id, candidate.run_id) > ($3::uuid, $4::uuid))
      ORDER BY candidate.contract_id, candidate.run_id LIMIT $5
    `, [scope.organisationId, scope.projectId, after?.contractId ?? null, after?.runId ?? null, reviewPageSize + 1])
    const candidates = rows.slice(0, reviewPageSize)
    const last = candidates.at(-1)
    return { candidates, next: rows.length > reviewPageSize && last ? last.contractId + "." + last.runId : null }
  })
}

export function requestIntegrityDeletion(pool: Pool, scope: ProjectScope, selection: IntegrityDeletionSelection, requestId: string) {
  const { contractId, runId, policyVersion, holdVersion } = selection
  if (![scope.projectId, contractId, runId, requestId].every(validUuid) ||
    !Number.isInteger(policyVersion) || policyVersion < 1 || policyVersion > 2_147_483_647 ||
    !Number.isInteger(holdVersion) || holdVersion < 0 || holdVersion > 2_147_483_647 || holdVersion % 2 !== 0) {
    return Promise.resolve("unavailable" as const)
  }

  return withOrganisationWrite(pool, scope, async client => {
    const keys = [scope.organisationId, scope.projectId, contractId, runId, policyVersion, holdVersion, requestId, scope.actorId]
    const qualified = `
      SELECT FROM crossclause.integrity_deletion_candidate
      WHERE (organisation_id, project_id, contract_id, run_id, policy_version, hold_version) = ($1, $2, $3, $4, $5, $6)`
    const { rowCount } = await client.query(`
      INSERT INTO crossclause.integrity_deletion_request
        (organisation_id, project_id, contract_id, run_id, snapshot_id, revision, completed_at, policy_version, hold_version,
         request_id, recorded_by, author_name)
      SELECT candidate.organisation_id, candidate.project_id, candidate.contract_id, candidate.run_id,
        candidate.snapshot_id, candidate.revision, candidate.completed_at, candidate.policy_version,
        candidate.hold_version, $7::uuid, actor.account_id, actor.display_name
      FROM crossclause.integrity_deletion_candidate AS candidate
      JOIN crossclause.account AS actor ON actor.account_id = $8 AND actor.auth_user_id = $8
      WHERE (candidate.organisation_id, candidate.project_id, candidate.contract_id, candidate.run_id,
             candidate.policy_version, candidate.hold_version) = ($1, $2, $3, $4, $5, $6)
      ON CONFLICT DO NOTHING
    `, keys)
    if (rowCount) return "recorded"

    const { rowCount: existing } = await client.query(`
      SELECT FROM crossclause.integrity_deletion_request
      WHERE (organisation_id, project_id, contract_id, run_id, policy_version, hold_version) = ($1, $2, $3, $4, $5, $6)
        AND ((request_id = $7 AND recorded_by = $8) OR EXISTS (${qualified}))
    `, keys)
    return existing ? "recorded" : "unavailable"
  })
}

type CompletedIntegrityDeletion = {
  requestId: string
  contractTitle: string | null
  completedAt: Date
  inspectedAt: Date | null
  state: "dated" | "none" | "unknown" | null
  affectedArchives: number | null
  lastExpiryAt: Date | null
}

export function listCompletedIntegrityDeletions(pool: Pool, scope: ProjectScope, before: string | null) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<CompletedIntegrityDeletion | { requestId: null }>(`
      SELECT item.*
      FROM crossclause.project AS project
      JOIN crossclause.membership AS owner USING (organisation_id)
      LEFT JOIN LATERAL (
        SELECT outcome.request_id AS "requestId", contract.title AS "contractTitle", outcome.recorded_at AS "completedAt",
          report.inspected_at AS "inspectedAt", report.state, report.affected_archives AS "affectedArchives",
          report.last_expiry_at AS "lastExpiryAt"
        FROM crossclause.integrity_deletion_outcome AS outcome
        JOIN crossclause.integrity_deletion_request AS request USING (organisation_id, project_id, request_id)
        LEFT JOIN crossclause.contract AS contract USING (organisation_id, project_id, contract_id)
        LEFT JOIN crossclause.integrity_backup_expiry_report AS report USING (organisation_id, project_id, request_id)
        WHERE (outcome.organisation_id, outcome.project_id) = (project.organisation_id, project.project_id)
          AND outcome.decision = 'completed' AND ($4::uuid IS NULL OR (outcome.recorded_at, outcome.request_id) < (
            SELECT anchor.recorded_at, anchor.request_id FROM crossclause.integrity_deletion_outcome AS anchor
            WHERE (anchor.organisation_id, anchor.project_id, anchor.request_id) = (project.organisation_id, project.project_id, $4)
              AND anchor.decision = 'completed'
          ))
        ORDER BY outcome.recorded_at DESC, outcome.request_id DESC LIMIT $5
      ) AS item ON true
      WHERE (project.organisation_id, project.project_id, owner.account_id) = ($1, $2, $3)
        AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL
    `, [scope.organisationId, scope.projectId, scope.actorId, before, reviewPageSize + 1])
    if (rows.length === 0) return null
    const completed = rows.filter((item): item is CompletedIntegrityDeletion => item.requestId !== null).slice(0, reviewPageSize)
    return { completed, next: rows.length > reviewPageSize ? completed.at(-1)?.requestId ?? null : null }
  })
}
