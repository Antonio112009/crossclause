// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { starterTemplates, type StarterReference } from "../lib/starter-templates.ts"
import { withOrganisationRead } from "./organisations.ts"
import type { ProjectScope } from "./projects.ts"

type RecentTemplate = StarterReference & { kind: "starter" | "project"; title: string }

export function recentProjectTemplates(pool: Pool, scope: ProjectScope) {
  const available = starterTemplates.map(({ id, version, title }) => ({ id, version, title }))
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<RecentTemplate>(`
      WITH used AS (
        SELECT c.starter_template_id, c.starter_template_version, c.created_at,
          c.project_template_id, c.project_template_version
        FROM crossclause.contract AS c
        JOIN crossclause.contract_revision AS first
          ON (first.organisation_id, first.project_id, first.contract_id) = (c.organisation_id, c.project_id, c.contract_id)
          AND first.revision = 1 AND first.request_id = c.contract_id
        WHERE c.organisation_id = $1 AND c.project_id = $2 AND c.created_by = $3
      ), available AS (
        SELECT 'starter' AS kind, active.id, active.version, active.title, used.created_at
        FROM used JOIN jsonb_to_recordset($4::jsonb) AS active(id text, version integer, title text)
          ON (used.starter_template_id, used.starter_template_version) = (active.id, active.version)
        UNION ALL
        SELECT 'project', template.template_id::text, template.version, template.name, used.created_at
        FROM used JOIN crossclause.project_template AS template
          ON (template.organisation_id, template.project_id, template.template_id, template.version) =
            ($1, $2, used.project_template_id, used.project_template_version)
        LEFT JOIN crossclause.project_template_availability AS availability
          ON (availability.organisation_id, availability.project_id, availability.template_id, availability.template_version) =
            (template.organisation_id, template.project_id, template.template_id, template.version)
        WHERE availability.withdrawn IS NOT TRUE
      )
      SELECT kind, id, version, title FROM available
      GROUP BY kind, id, version, title
      ORDER BY max(created_at) DESC, kind, id, version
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
