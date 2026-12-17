// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import type { ContractScope } from "./contracts.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite } from "./organisations.ts"

export type SnapshotReviewRequest = { snapshotId: string; revision: number; author: string; submittedAt: Date }

export function listSnapshotReviewRequests(pool: Pool, scope: ContractScope) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<SnapshotReviewRequest>(`
      SELECT snapshot_id AS "snapshotId", revision, author_name AS author, submitted_at AS "submittedAt"
      FROM crossclause.snapshot_review_request
      WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3
      ORDER BY revision DESC
    `, [scope.organisationId, scope.projectId, scope.contractId])
    return new Map(rows.map(row => [row.revision, row]))
  })
}

export async function submitSnapshotForReview(pool: Pool, scope: ContractScope, snapshotId: string) {
  if (!validUuid(snapshotId)) return null
  const keys = [scope.organisationId, scope.projectId, scope.contractId, snapshotId, scope.actorId]
  return withOrganisationWrite(pool, scope, async client => {
    const result = await client.query<{ snapshotId: string }>(`
      INSERT INTO crossclause.snapshot_review_request
        (organisation_id, project_id, contract_id, revision, snapshot_id, author_id, author_name)
      SELECT s.organisation_id, s.project_id, s.contract_id, s.revision, s.snapshot_id, actor.account_id, actor.display_name
      FROM crossclause.contract_snapshot AS s CROSS JOIN crossclause.account AS actor
      WHERE s.organisation_id = $1 AND s.project_id = $2 AND s.contract_id = $3 AND s.snapshot_id = $4
        AND actor.account_id = $5 AND actor.auth_user_id = $5
        AND crossclause.can_edit_project(s.organisation_id, s.project_id)
      ON CONFLICT (organisation_id, project_id, contract_id, revision) DO NOTHING
      RETURNING snapshot_id AS "snapshotId"
    `, keys)
    if (result.rows[0]) return result.rows[0]

    const submitted = await client.query<{ snapshotId: string }>(`
      SELECT request.snapshot_id AS "snapshotId"
      FROM crossclause.contract_snapshot AS s JOIN crossclause.snapshot_review_request AS request
        USING (organisation_id, project_id, contract_id, revision)
      WHERE s.organisation_id = $1 AND s.project_id = $2 AND s.contract_id = $3 AND s.snapshot_id = $4
        AND crossclause.can_edit_project(s.organisation_id, s.project_id)
    `, keys.slice(0, 4))
    return submitted.rows[0] ?? null
  })
}
