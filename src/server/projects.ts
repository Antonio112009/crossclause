// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool, PoolClient } from "pg"
import { validUuid, withOrganisationRead, withOrganisationWrite, type OrganisationScope } from "./organisations.ts"

export const projectNameLimit = 160
export type ProjectScope = OrganisationScope & { projectId: string }
type Project = { id: string; name: string }
type ProjectDetails = Project & { archivedAt: Date | null }
type ProjectSettings = { name: string; version: number; archivedAt: Date | null }

export function projectName(value: unknown) {
  if (typeof value !== "string") return null
  const name = value.trim()
  return name && name.length <= projectNameLimit && !name.includes("\0") ? name : null
}

export function listProjects(pool: Pool, scope: OrganisationScope, archived = false): Promise<Project[]> {
  return withOrganisationRead(pool, scope, async client => {
    const result = await client.query<Project>(`
      SELECT project_id AS id, name FROM crossclause.project
      WHERE organisation_id = $1 AND (archived_at IS NOT NULL) = $2 ORDER BY name, project_id
    `, [scope.organisationId, archived])
    return result.rows
  })
}

export function listEditableProjects(pool: Pool, scope: OrganisationScope): Promise<Project[]> {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<Project>(`
      SELECT project_id AS id, name FROM crossclause.project
      WHERE organisation_id = $1 AND archived_at IS NULL
        AND crossclause.can_edit_project(organisation_id, project_id)
      ORDER BY name, project_id
    `, [scope.organisationId])
    return rows
  })
}

export function readProject(pool: Pool, scope: OrganisationScope, projectId: string): Promise<ProjectDetails | null> {
  return withOrganisationRead(pool, scope, async client => {
    const result = await client.query<ProjectDetails>(`
      SELECT project_id AS id, name, archived_at AS "archivedAt" FROM crossclause.project
      WHERE organisation_id = $1 AND project_id = $2
    `, [scope.organisationId, projectId])
    return result.rows[0] ?? null
  })
}

async function ownerSettings(client: PoolClient, scope: ProjectScope): Promise<ProjectSettings | null> {
  const { rows } = await client.query<ProjectSettings>(`
    SELECT p.name, p.settings_version AS version, p.archived_at AS "archivedAt" FROM crossclause.project AS p
    JOIN crossclause.membership AS member USING (organisation_id)
    WHERE p.organisation_id = $1 AND p.project_id = $2 AND member.permission_role = 'owner'
  `, [scope.organisationId, scope.projectId])
  return rows[0] ?? null
}

export function readProjectSettings(pool: Pool, scope: ProjectScope) {
  return withOrganisationRead(pool, scope, client => ownerSettings(client, scope))
}

type ProjectInventory = { contracts: string; revisions: string; snapshots: string; notes: string; checks: string }
type ProjectDeletionReview = ProjectInventory & {
  name: string
  archivedAt: Date | null
  reviewedAt: Date
  held: boolean
  indexedClauses: string
  exportEvents: string
  usedTemplateVersions: string
  linkedClients: string
  pinnedLetterheadVersions: string
  pinnedLogos: string
}

const inventoryColumns = `
  (SELECT count(*)::text FROM crossclause.contract WHERE organisation_id = $1 AND project_id = $2) AS contracts,
  (SELECT count(*)::text FROM crossclause.contract_revision WHERE organisation_id = $1 AND project_id = $2) AS revisions,
  (SELECT count(*)::text FROM crossclause.contract_snapshot WHERE organisation_id = $1 AND project_id = $2) AS snapshots,
  (SELECT count(*)::text FROM crossclause.clause_note WHERE organisation_id = $1 AND project_id = $2) AS notes,
  (SELECT count(*)::text FROM crossclause.integrity_run WHERE organisation_id = $1 AND project_id = $2) AS checks`

const inventoryOwnerScope = `
  FROM crossclause.project AS project
  JOIN crossclause.membership AS owner USING (organisation_id)
  WHERE project.organisation_id = $1 AND project.project_id = $2
    AND owner.account_id = $3 AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL`

export function readProjectInventory(pool: Pool, scope: ProjectScope) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<ProjectInventory>(`SELECT ${inventoryColumns} ${inventoryOwnerScope}`,
      [scope.organisationId, scope.projectId, scope.actorId])
    return rows[0] ?? null
  })
}

export function readProjectDeletionReview(pool: Pool, scope: ProjectScope) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<ProjectDeletionReview>(`
      SELECT project.name, project.archived_at AS "archivedAt", statement_timestamp() AS "reviewedAt",
        coalesce((SELECT active FROM crossclause.project_preservation_hold_event
          WHERE organisation_id = $1 AND project_id = $2 ORDER BY version DESC LIMIT 1), false) AS held,
        ${inventoryColumns},
        (SELECT count(*)::text FROM crossclause.contract_clause_search AS indexed
          JOIN crossclause.contract AS contract
            ON (contract.organisation_id, contract.project_id, contract.contract_id, contract.head_revision)
             = (indexed.organisation_id, indexed.project_id, indexed.contract_id, indexed.revision)
          WHERE indexed.organisation_id = $1 AND indexed.project_id = $2) AS "indexedClauses",
        (SELECT count(*)::text FROM crossclause.document_export_event
          WHERE organisation_id = $1 AND project_id = $2) AS "exportEvents",
        (SELECT count(DISTINCT (project_template_id, project_template_version))::text FROM crossclause.contract
          WHERE organisation_id = $1 AND project_id = $2 AND project_template_id IS NOT NULL) AS "usedTemplateVersions",
        (SELECT count(*)::text FROM crossclause.project_client
          WHERE organisation_id = $1 AND project_id = $2) AS "linkedClients",
        (SELECT count(DISTINCT (letterhead->>'id', letterhead->>'version'))::text FROM crossclause.contract_revision
          WHERE organisation_id = $1 AND project_id = $2 AND letterhead IS NOT NULL) AS "pinnedLetterheadVersions",
        (SELECT count(DISTINCT letterhead->>'logoSha256')::text FROM crossclause.contract_revision
          WHERE organisation_id = $1 AND project_id = $2 AND letterhead IS NOT NULL) AS "pinnedLogos"
      ${inventoryOwnerScope}
    `, [scope.organisationId, scope.projectId, scope.actorId])
    return rows[0] ?? null
  })
}

export async function renameProject(pool: Pool, scope: ProjectScope, version: number, value: string) {
  const name = projectName(value)
  if (!name || !validUuid(scope.projectId) || !Number.isInteger(version) || version < 1 || version >= 2_147_483_647) {
    return "unavailable"
  }
  return withOrganisationWrite(pool, scope, async client => {
    const updated = await client.query(`
      UPDATE crossclause.project SET name = $4, settings_version = settings_version + 1
      WHERE organisation_id = $1 AND project_id = $2 AND settings_version = $3 AND name <> $4 AND archived_at IS NULL
    `, [scope.organisationId, scope.projectId, version, name])
    if (updated.rowCount === 1) return "saved"

    const current = await ownerSettings(client, scope)
    if (!current || current.archivedAt) return "unavailable"
    if (current.name === name && (current.version === version || current.version === version + 1)) return "saved"
    return "conflict"
  })
}

export async function setProjectArchived(pool: Pool, scope: ProjectScope, version: number, archived: boolean) {
  if (!validUuid(scope.projectId) || !Number.isInteger(version) || version < 1 || version >= 2_147_483_647 ||
    typeof archived !== "boolean") return "unavailable"
  return withOrganisationWrite(pool, scope, async client => {
    const changed = await client.query(`
      UPDATE crossclause.project
      SET archived_at = CASE WHEN $4::boolean THEN clock_timestamp() ELSE NULL END,
        settings_version = settings_version + 1
      WHERE organisation_id = $1 AND project_id = $2 AND settings_version = $3
        AND (archived_at IS NOT NULL) <> $4
    `, [scope.organisationId, scope.projectId, version, archived])
    if (changed.rowCount === 1) return "saved"

    const current = await ownerSettings(client, scope)
    if (!current) return "unavailable"
    if (Boolean(current.archivedAt) === archived && (current.version === version || current.version === version + 1)) return "saved"
    return "conflict"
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
