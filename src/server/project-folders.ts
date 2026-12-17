// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { validUuid, withOrganisationRead, withOrganisationWrite } from "./organisations.ts"
import { projectName, type ProjectScope } from "./projects.ts"

type Folder = { id: string; name: string; version: number }

export function browseProjectFolders(pool: Pool, scope: ProjectScope, parentId: string | null) {
  return withOrganisationRead(pool, scope, async client => {
    const keys = [scope.organisationId, scope.projectId, parentId]
    const path = parentId === null ? [] : (await client.query<Folder>(`
      WITH RECURSIVE tree AS (
        SELECT folder_id, parent_folder_id, name, settings_version, ARRAY[folder_id] AS visited
        FROM crossclause.project_folder
        WHERE organisation_id = $1 AND project_id = $2 AND folder_id = $3
        UNION ALL
        SELECT f.folder_id, f.parent_folder_id, f.name, f.settings_version, tree.visited || f.folder_id
        FROM crossclause.project_folder AS f JOIN tree ON f.folder_id = tree.parent_folder_id
        WHERE f.organisation_id = $1 AND f.project_id = $2 AND NOT f.folder_id = ANY(tree.visited)
      )
      SELECT folder_id AS id, name, settings_version AS version FROM tree
      ORDER BY cardinality(visited) DESC
    `, keys)).rows
    if (parentId !== null && !path.length) return null

    const { rows } = await client.query<Folder>(`
      SELECT folder_id AS id, name, settings_version AS version FROM crossclause.project_folder
      WHERE organisation_id = $1 AND project_id = $2 AND parent_folder_id IS NOT DISTINCT FROM $3::uuid
      ORDER BY name, folder_id
    `, keys)
    return { path, folders: rows }
  })
}

export async function createProjectFolder(pool: Pool, scope: ProjectScope, folderId: string, parentId: string | null, value: string) {
  const name = projectName(value)
  if (!name || !validUuid(folderId) || (parentId !== null && (!validUuid(parentId) || parentId === folderId))) return null
  return withOrganisationWrite(pool, scope, async client => {
    const keys = [scope.organisationId, scope.projectId, folderId, parentId, scope.actorId, name]
    const created = await client.query<Folder>(`
      INSERT INTO crossclause.project_folder (organisation_id, project_id, folder_id, parent_folder_id, created_by, name)
      SELECT $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6
      WHERE crossclause.can_edit_project($1, $2) AND ($4::uuid IS NULL OR EXISTS (
        SELECT FROM crossclause.project_folder WHERE organisation_id = $1 AND project_id = $2 AND folder_id = $4
      ))
      ON CONFLICT (organisation_id, project_id, folder_id) DO NOTHING
      RETURNING folder_id AS id, name, settings_version AS version
    `, keys)
    if (created.rows[0]) return created.rows[0]
    const retry = await client.query<Folder>(`
      SELECT folder_id AS id, name, settings_version AS version FROM crossclause.project_folder
      WHERE organisation_id = $1 AND project_id = $2 AND folder_id = $3
        AND parent_folder_id IS NOT DISTINCT FROM $4::uuid AND created_by = $5 AND name = $6
        AND crossclause.can_edit_project($1, $2)
    `, keys)
    return retry.rows[0] ?? null
  })
}

export async function renameProjectFolder(pool: Pool, scope: ProjectScope, folderId: string, version: number, value: string) {
  const name = projectName(value)
  if (!validUuid(folderId) || !name || !Number.isInteger(version) || version < 1 || version >= 2_147_483_647) return "unavailable"
  return withOrganisationWrite(pool, scope, async client => {
    const updated = await client.query(`
      UPDATE crossclause.project_folder SET name = $5, settings_version = settings_version + 1
      WHERE organisation_id = $1 AND project_id = $2 AND folder_id = $3 AND settings_version = $4 AND name <> $5
        AND crossclause.can_edit_project($1, $2)
    `, [scope.organisationId, scope.projectId, folderId, version, name])
    if (updated.rowCount === 1) return "saved"

    const current = await client.query<{ name: string; version: number }>(`
      SELECT name, settings_version AS version FROM crossclause.project_folder
      WHERE organisation_id = $1 AND project_id = $2 AND folder_id = $3 AND crossclause.can_edit_project($1, $2)
    `, [scope.organisationId, scope.projectId, folderId])
    const folder = current.rows[0]
    if (!folder) return "unavailable"
    if (folder.name === name && (folder.version === version || folder.version === version + 1)) return "saved"
    return "conflict"
  })
}
