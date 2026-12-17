// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { withOrganisationRead, type OrganisationScope } from "./organisations.ts"

export type DocumentActivity = {
  projectId: string
  contractId: string
  title: string
  revision: number
  savedAt: Date
  author: string
  restoredFrom: number | null
  undoesRevision: number | null
}

export function recentOrganisationActivity(pool: Pool, scope: OrganisationScope) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<DocumentActivity>(`
      SELECT c.project_id AS "projectId", c.contract_id AS "contractId", c.title, r.revision,
        r.created_at AS "savedAt", r.author_name AS author, r.restored_from AS "restoredFrom",
        r.undoes_revision AS "undoesRevision"
      FROM crossclause.contract AS c JOIN crossclause.contract_revision AS r
        ON (c.organisation_id, c.project_id, c.contract_id, c.head_revision) =
          (r.organisation_id, r.project_id, r.contract_id, r.revision)
      JOIN crossclause.project AS project ON (project.organisation_id, project.project_id) = (c.organisation_id, c.project_id)
      WHERE c.organisation_id = $1 AND project.archived_at IS NULL
      ORDER BY r.created_at DESC, c.project_id, c.contract_id
      LIMIT 6
    `, [scope.organisationId])
    return rows
  })
}
