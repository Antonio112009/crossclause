// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { starterTemplates, type StarterReference } from "../lib/starter-templates.ts"
import { withOrganisationRead } from "./organisations.ts"
import type { ProjectScope } from "./projects.ts"

export function recentProjectStarters(pool: Pool, scope: ProjectScope) {
  const available = starterTemplates.map(({ id, version }) => ({ id, version }))
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<StarterReference>(`
      SELECT active.id, active.version
      FROM crossclause.contract AS c
      JOIN jsonb_to_recordset($4::jsonb) AS active(id text, version integer)
        ON (c.starter_template_id, c.starter_template_version) = (active.id, active.version)
      JOIN crossclause.contract_revision AS first
        ON (first.organisation_id, first.project_id, first.contract_id) = (c.organisation_id, c.project_id, c.contract_id)
        AND first.revision = 1 AND first.request_id = c.contract_id
      WHERE c.organisation_id = $1 AND c.project_id = $2 AND c.created_by = $3
      GROUP BY active.id, active.version
      ORDER BY max(c.created_at) DESC, active.id, active.version
      LIMIT 3
    `, [scope.organisationId, scope.projectId, scope.actorId, JSON.stringify(available)])
    return rows
  })
}

export function projectSnapshotSources(pool: Pool, scope: ProjectScope) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<{ id: string; title: string }>(`
      SELECT c.contract_id AS id, c.title
      FROM crossclause.contract AS c
      WHERE c.organisation_id = $1 AND c.project_id = $2 AND EXISTS (
        SELECT FROM crossclause.contract_snapshot AS s
        WHERE (s.organisation_id, s.project_id, s.contract_id) = (c.organisation_id, c.project_id, c.contract_id)
      )
      ORDER BY c.title, c.contract_id
    `, [scope.organisationId, scope.projectId])
    return rows
  })
}
