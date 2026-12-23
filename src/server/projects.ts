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

export function listActiveProjectSummaries(pool: Pool, scope: OrganisationScope) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<Project & { contracts: number; savedAt: Date | null }>(`
      SELECT project.project_id AS id, project.name, count(contract.contract_id)::integer AS contracts,
        max(head.created_at) AS "savedAt"
      FROM crossclause.project AS project
      LEFT JOIN crossclause.contract AS contract USING (organisation_id, project_id)
      LEFT JOIN crossclause.contract_revision AS head
        ON (head.organisation_id, head.project_id, head.contract_id, head.revision)
          = (contract.organisation_id, contract.project_id, contract.contract_id, contract.head_revision)
      WHERE project.organisation_id = $1 AND project.archived_at IS NULL
      GROUP BY project.project_id, project.name ORDER BY project.name, project.project_id
    `, [scope.organisationId])
    return rows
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
type DeletionInventory = ProjectInventory & {
  indexedClauses: string
  exportEvents: string
  usedTemplateVersions: string
  linkedClients: string
  pinnedLetterheadVersions: string
  pinnedLogos: string
}
export type ProjectDeletionSelection = {
  settingsVersion: number
  archivedKey: string
  policyVersion: number
  holdVersion: number
  inventory: DeletionInventory
}
type ProjectDeletionReview = {
  name: string
  archivedAt: Date | null
  reviewedAt: Date
  reviewAt: Date | null
  held: boolean
  due: boolean
  inventory: DeletionInventory
  settingsVersion: number
  archivedKey: string | null
  policyVersion: number | null
  holdVersion: number
  requestId: string | null
}

export function readProjectInventory(pool: Pool, scope: ProjectScope) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<ProjectInventory>(`
      SELECT contracts, revisions, snapshots, notes, checks
      FROM crossclause.project_retention_inventory
      WHERE organisation_id = $1 AND project_id = $2
    `, [scope.organisationId, scope.projectId])
    return rows[0] ?? null
  })
}

export function readProjectDeletionReview(pool: Pool, scope: ProjectScope) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows: [review] } = await client.query<ProjectDeletionReview>(`
      SELECT review.name, review.archived_at AS "archivedAt", statement_timestamp() AS "reviewedAt",
        review.review_at AS "reviewAt", review.held, review.review_at <= statement_timestamp() IS TRUE AS due,
        review.inventory, review.settings_version AS "settingsVersion",
        to_char(review.archived_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "archivedKey",
        review.policy_version AS "policyVersion", review.hold_version AS "holdVersion",
        request.request_id AS "requestId"
      FROM crossclause.project_deletion_review AS review
      LEFT JOIN crossclause.project_deletion_request AS request
        ON review.review_at <= statement_timestamp()
        AND (review.organisation_id, review.project_id, review.settings_version, review.archived_at,
             review.policy_version, review.hold_version, review.inventory)
          = (request.organisation_id, request.project_id, request.settings_version, request.archived_at,
             request.policy_version, request.hold_version, request.inventory)
      WHERE review.organisation_id = $1 AND review.project_id = $2
    `, [scope.organisationId, scope.projectId])
    if (!review) return null
    const { archivedKey, policyVersion, settingsVersion, holdVersion, inventory } = review
    const selection: ProjectDeletionSelection | null = review.due && archivedKey && policyVersion
      ? { archivedKey, policyVersion, settingsVersion, holdVersion, inventory } : null
    return { ...review, selection }
  })
}

const matchesArchiveReview = `
  (organisation_id, project_id, settings_version, archived_at, policy_version, hold_version, inventory)
    = ($1, $2, $3, $4::timestamptz, $5, $6, $7::jsonb)`

const dueArchiveReview = `
  FROM crossclause.project_deletion_review
  WHERE (${matchesArchiveReview}) AND review_at <= statement_timestamp()`

export function requestArchivedProjectDeletion(pool: Pool, scope: ProjectScope, selection: ProjectDeletionSelection, requestId: string) {
  const { settingsVersion, archivedKey, policyVersion, holdVersion, inventory } = selection
  const isInt = (value: number, minimum: number) => Number.isInteger(value) && value >= minimum && value <= 2_147_483_647
  if (![scope.projectId, requestId].every(validUuid) || !isInt(settingsVersion, 1) || !isInt(policyVersion, 1) ||
    !isInt(holdVersion, 0) || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(archivedKey)) {
    return Promise.resolve("unavailable" as const)
  }

  return withOrganisationWrite(pool, scope, async client => {
    const values = [scope.organisationId, scope.projectId, settingsVersion, archivedKey, policyVersion, holdVersion,
      inventory, requestId, scope.actorId]
    const { rowCount } = await client.query(`
      INSERT INTO crossclause.project_deletion_request
        (organisation_id, project_id, settings_version, archived_at, policy_version, hold_version,
         inventory, request_id, recorded_by, author_name)
      SELECT review.*, $8::uuid, actor.account_id, actor.display_name
      FROM (
        SELECT organisation_id, project_id, settings_version, archived_at, policy_version, hold_version, inventory
        ${dueArchiveReview}
      ) AS review
      JOIN crossclause.account AS actor ON actor.account_id = $9 AND actor.auth_user_id = $9
      ON CONFLICT DO NOTHING
    `, values)
    if (rowCount) return "recorded"

    const { rowCount: existing } = await client.query(`
      SELECT FROM crossclause.project_deletion_request
      WHERE (${matchesArchiveReview}) AND ((request_id = $8 AND recorded_by = $9) OR EXISTS (SELECT ${dueArchiveReview}))
    `, values)
    return existing ? "recorded" : "unavailable"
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
