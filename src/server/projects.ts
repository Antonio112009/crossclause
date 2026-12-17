// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { validUuid, withOrganisationRead, withOrganisationWrite, type OrganisationScope } from "./organisations.ts"

export const projectNameLimit = 160
export type ProjectScope = OrganisationScope & { projectId: string }
type Project = { id: string; name: string }

export function projectName(value: unknown) {
  if (typeof value !== "string") return null
  const name = value.trim()
  return name && name.length <= projectNameLimit && !name.includes("\0") ? name : null
}

export function listProjects(pool: Pool, scope: OrganisationScope): Promise<Project[]> {
  return withOrganisationRead(pool, scope, async client => {
    const result = await client.query<Project>(`
      SELECT project_id AS id, name FROM crossclause.project
      WHERE organisation_id = $1 ORDER BY name, project_id
    `, [scope.organisationId])
    return result.rows
  })
}

export function readProject(pool: Pool, scope: OrganisationScope, projectId: string): Promise<Project | null> {
  return withOrganisationRead(pool, scope, async client => {
    const result = await client.query<Project>(`
      SELECT project_id AS id, name FROM crossclause.project
      WHERE organisation_id = $1 AND project_id = $2
    `, [scope.organisationId, projectId])
    return result.rows[0] ?? null
  })
}

export async function createProject(pool: Pool, scope: OrganisationScope, projectId: string, name: string): Promise<Project | null> {
  const title = projectName(name)
  if (!validUuid(projectId) || !title) throw new Error("Invalid project details")
  const { organisationId, actorId } = scope
  return withOrganisationWrite(pool, scope, async client => {
    const result = await client.query<Project>(`
      INSERT INTO crossclause.project (organisation_id, project_id, created_by, name)
      SELECT $1::uuid, $2::uuid, $3::uuid, $4 WHERE EXISTS (
        SELECT FROM crossclause.membership
        WHERE organisation_id = $1 AND account_id = $3 AND permission_role = 'owner'
      )
      ON CONFLICT (organisation_id, project_id) DO NOTHING
      RETURNING project_id AS id, name
    `, [organisationId, projectId, actorId, title])
    if (result.rows[0]) return result.rows[0]

    // A concurrent retry can finish after this insert's snapshot was taken.
    const previous = await client.query<Project>(`
      SELECT p.project_id AS id, p.name FROM crossclause.project AS p
      JOIN crossclause.membership AS member USING (organisation_id)
      WHERE p.organisation_id = $1 AND p.project_id = $2 AND p.created_by = $3 AND p.name = $4
        AND member.account_id = $3 AND member.permission_role = 'owner'
    `, [organisationId, projectId, actorId, title])
    return previous.rows[0] ?? null
  })
}
