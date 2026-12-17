// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool, PoolClient } from "pg"
import { parseProjectTemplateOutline, type ProjectTemplateOutline } from "../lib/project-template-outlines.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite } from "./organisations.ts"
import type { ProjectScope } from "./projects.ts"

export type ProjectTemplate = ProjectTemplateOutline & { id: string; version: number }

export function listProjectTemplates(pool: Pool, scope: ProjectScope) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<ProjectTemplate>(`
      SELECT template_id AS id, version, name, purpose, headings
      FROM crossclause.project_template
      WHERE organisation_id = $1 AND project_id = $2
      ORDER BY name, template_id, version DESC
    `, [scope.organisationId, scope.projectId])
    return rows
  })
}

export async function readProjectTemplate(client: PoolClient, scope: ProjectScope, id: string, version: number) {
  const { rows } = await client.query<ProjectTemplate>(`
    SELECT template_id AS id, version, name, purpose, headings
    FROM crossclause.project_template
    WHERE organisation_id = $1 AND project_id = $2 AND template_id = $3 AND version = $4
  `, [scope.organisationId, scope.projectId, id, version])
  return rows[0] ?? null
}

export function createProjectTemplate(pool: Pool, scope: ProjectScope, id: string, input: ProjectTemplateOutline) {
  const template = parseProjectTemplateOutline(input.name, input.purpose, input.headings.join("\n"))
  if (!validUuid(id) || !template) return Promise.resolve(null)
  const { name, purpose, headings } = template
  return withOrganisationWrite(pool, scope, async client => {
    const { rows } = await client.query<ProjectTemplate>(`
      INSERT INTO crossclause.project_template (organisation_id, project_id, template_id, version, name, purpose, headings, created_by)
      SELECT $1::uuid, $2::uuid, $3::uuid, 1, $4, $5, $6, $7
      WHERE crossclause.can_edit_project($1, $2)
      ON CONFLICT (organisation_id, project_id, template_id, version) DO NOTHING
      RETURNING template_id AS id, version, name, purpose, headings
    `, [scope.organisationId, scope.projectId, id, name, purpose, headings, scope.actorId])
    if (rows[0]) return rows[0]

    const previous = await readProjectTemplate(client, scope, id, 1)
    return previous?.name === name && previous.purpose === purpose &&
      previous.headings.length === headings.length && previous.headings.every((heading, index) => heading === headings[index])
      ? previous : null
  })
}
