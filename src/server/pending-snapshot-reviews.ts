// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { withOrganisationRead, type OrganisationScope } from "./organisations.ts"

type PendingReview = { snapshotId: string; snapshotName: string; revision: number; submittedByViewer: boolean }
type PendingContract = {
  projectId: string; project: string; contractId: string; title: string; snapshots: PendingReview[]
}
type ReviewRow = Omit<PendingContract, "snapshots"> & PendingReview

export function pendingOrganisationSnapshotReviews(pool: Pool, scope: OrganisationScope, location: "workspace" | "home" = "workspace") {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<ReviewRow | { projectId: null }>(`
      WITH visible_organisation AS (
        SELECT organisation.organisation_id FROM crossclause.organisation AS organisation
        JOIN crossclause.membership AS colleague USING (organisation_id)
        WHERE organisation.organisation_id = $1 AND colleague.account_id = $2 AND colleague.revoked_at IS NULL
          AND (colleague.permission_role = 'owner' OR (NOT $3::boolean AND colleague.permission_role = 'reviewer'))
          AND (NOT $3::boolean OR NOT organisation.isolated)
      )
      SELECT pending.* FROM visible_organisation LEFT JOIN LATERAL (
        SELECT request.project_id AS "projectId", project.name AS project,
          request.contract_id AS "contractId", contract.title,
          request.snapshot_id AS "snapshotId", snapshot.name AS "snapshotName", request.revision,
          request.author_id = $2 AS "submittedByViewer"
        FROM crossclause.snapshot_review_request AS request
        JOIN crossclause.contract_snapshot AS snapshot USING (organisation_id, project_id, contract_id, snapshot_id)
        JOIN crossclause.contract AS contract USING (organisation_id, project_id, contract_id)
        JOIN crossclause.project AS project USING (organisation_id, project_id)
        LEFT JOIN crossclause.snapshot_review_return AS decision
          ON (decision.organisation_id, decision.project_id, decision.contract_id, decision.revision) =
            (request.organisation_id, request.project_id, request.contract_id, request.revision)
        WHERE request.organisation_id = visible_organisation.organisation_id AND decision.revision IS NULL
          AND crossclause.project_is_active(request.organisation_id, request.project_id)
          AND crossclause.can_discuss_contract(request.organisation_id, request.project_id, request.contract_id)
      ) AS pending ON TRUE
      ORDER BY pending.project, pending.title, pending."projectId", pending."contractId", pending.revision DESC
    `, [scope.organisationId, scope.actorId, location === "home"])
    if (!rows.length) return null

    const contracts = new Map<string, PendingContract>()
    for (const row of rows) {
      if (!row.projectId) continue
      const { projectId, project, contractId, title, ...snapshot } = row
      const key = `${projectId}/${contractId}`
      const contract = contracts.get(key)
      if (contract) contract.snapshots.push(snapshot)
      else contracts.set(key, { projectId, project, contractId, title, snapshots: [snapshot] })
    }
    return [...contracts.values()]
  })
}
