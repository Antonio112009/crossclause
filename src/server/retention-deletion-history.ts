// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { withOrganisationRead, type OrganisationScope } from "./organisations.ts"
import type { ProjectScope } from "./projects.ts"

const tables = {
  checks: {
    outcome: "integrity_deletion_outcome",
    request: "integrity_deletion_request",
    report: "integrity_backup_expiry_report",
  },
  discussions: {
    outcome: "discussion_deletion_outcome",
    request: "discussion_deletion_request",
    report: "discussion_backup_expiry_report",
  },
} as const

export type RetentionResource = keyof typeof tables

const reviewPageSize = 25

export type RetentionExpiryReport = {
  requestId: string
  completedAt: Date
  inspectedAt: Date | null
  state: "dated" | "none" | "unknown" | null
  affectedArchives: number | null
  lastExpiryAt: Date | null
}

type CompletedRetentionDeletion = RetentionExpiryReport & { contractTitle: string | null }
type CompletedProjectDeletion = RetentionExpiryReport & { operationId: string; projectId: string }

export function listCompletedProjectDeletions(pool: Pool, scope: OrganisationScope, before: string | null) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<CompletedProjectDeletion | { operationId: null }>(`
      SELECT item.*
      FROM crossclause.membership AS owner
      LEFT JOIN LATERAL (
        SELECT operation.operation_id AS "operationId", operation.project_id AS "projectId",
          operation.request_id AS "requestId", operation.decided_at AS "completedAt",
          report.inspected_at AS "inspectedAt", report.state, report.affected_archives AS "affectedArchives",
          report.last_expiry_at AS "lastExpiryAt"
        FROM crossclause.project_deletion_operation AS operation
        LEFT JOIN crossclause.project_backup_expiry_report AS report USING (organisation_id, project_id, request_id)
        WHERE operation.organisation_id = owner.organisation_id AND operation.decision = 'completed'
          AND ($3::uuid IS NULL OR (operation.decided_at, operation.operation_id) < (
            SELECT anchor.decided_at, anchor.operation_id FROM crossclause.project_deletion_operation AS anchor
            WHERE anchor.organisation_id = owner.organisation_id AND anchor.operation_id = $3
              AND anchor.decision = 'completed'
          ))
        ORDER BY operation.decided_at DESC, operation.operation_id DESC LIMIT $4
      ) AS item ON true
      WHERE (owner.organisation_id, owner.account_id) = ($1, $2)
        AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL
      ORDER BY item."completedAt" DESC, item."operationId" DESC
    `, [scope.organisationId, scope.actorId, before, reviewPageSize + 1])
    if (rows.length === 0) return null
    const completed = rows.filter((item): item is CompletedProjectDeletion => item.operationId !== null).slice(0, reviewPageSize)
    return { completed, next: rows.length > reviewPageSize ? completed.at(-1)?.operationId ?? null : null }
  })
}

export function listCompletedRetentionDeletions(pool: Pool, scope: ProjectScope, resource: RetentionResource, before: string | null) {
  const { outcome, request, report } = tables[resource]
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<CompletedRetentionDeletion | { requestId: null }>(`
      SELECT item.*
      FROM crossclause.project AS project
      JOIN crossclause.membership AS owner USING (organisation_id)
      LEFT JOIN LATERAL (
        SELECT outcome.request_id AS "requestId", contract.title AS "contractTitle", outcome.recorded_at AS "completedAt",
          report.inspected_at AS "inspectedAt", report.state, report.affected_archives AS "affectedArchives",
          report.last_expiry_at AS "lastExpiryAt"
        FROM crossclause.${outcome} AS outcome
        JOIN crossclause.${request} AS request USING (organisation_id, project_id, request_id)
        LEFT JOIN crossclause.contract AS contract USING (organisation_id, project_id, contract_id)
        LEFT JOIN crossclause.${report} AS report USING (organisation_id, project_id, request_id)
        WHERE (outcome.organisation_id, outcome.project_id) = (project.organisation_id, project.project_id)
          AND outcome.decision = 'completed' AND ($4::uuid IS NULL OR (outcome.recorded_at, outcome.request_id) < (
            SELECT anchor.recorded_at, anchor.request_id FROM crossclause.${outcome} AS anchor
            WHERE (anchor.organisation_id, anchor.project_id, anchor.request_id) = (project.organisation_id, project.project_id, $4)
              AND anchor.decision = 'completed'
          ))
        ORDER BY outcome.recorded_at DESC, outcome.request_id DESC LIMIT $5
      ) AS item ON true
      WHERE (project.organisation_id, project.project_id, owner.account_id) = ($1, $2, $3)
        AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL
      ORDER BY item."completedAt" DESC, item."requestId" DESC
    `, [scope.organisationId, scope.projectId, scope.actorId, before, reviewPageSize + 1])
    if (rows.length === 0) return null
    const completed = rows.filter((item): item is CompletedRetentionDeletion => item.requestId !== null).slice(0, reviewPageSize)
    return { completed, next: rows.length > reviewPageSize ? completed.at(-1)?.requestId ?? null : null }
  })
}

export function listCompletedIntegrityDeletions(pool: Pool, scope: ProjectScope, before: string | null) {
  return listCompletedRetentionDeletions(pool, scope, "checks", before)
}
