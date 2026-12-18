// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { organisationName, validUuid, withOrganisationRead, withOrganisationWrite, type OrganisationScope } from "./organisations.ts"
import type { ProjectScope } from "./projects.ts"

type Client = { id: string; name: string }

export function listOrganisationClients(pool: Pool, scope: OrganisationScope) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<Client>(`
      SELECT client_id AS id, name FROM crossclause.organisation_client
      WHERE organisation_id = $1 ORDER BY name, client_id
    `, [scope.organisationId])
    return rows
  })
}


type NameChange = { version: number; previousName: string; name: string; actorName: string; changedAt: string }

type DirectoryClient = Client & {
  version: number
  history: NameChange[]
  projects: { id: string; name: string; archived: boolean }[]
}

export function listClientDirectory(pool: Pool, scope: OrganisationScope) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<DirectoryClient>(`
      SELECT oc.client_id AS id, oc.name, oc.name_version AS version,
        COALESCE((SELECT jsonb_agg(jsonb_build_object('version', h.version, 'previousName', h.previous_name,
          'name', h.name, 'actorName', h.actor_name, 'changedAt', h.changed_at) ORDER BY h.version DESC)
          FROM crossclause.organisation_client_name_change AS h
          WHERE (h.organisation_id, h.client_id) = (oc.organisation_id, oc.client_id)), '[]'::jsonb) AS history,
        COALESCE(jsonb_agg(jsonb_build_object('id', p.project_id, 'name', p.name, 'archived', p.archived_at IS NOT NULL)
          ORDER BY (p.archived_at IS NOT NULL), p.name, p.project_id)
          FILTER (WHERE p.project_id IS NOT NULL), '[]'::jsonb) AS projects
      FROM crossclause.organisation_client AS oc
      LEFT JOIN crossclause.project_client AS pc USING (organisation_id, client_id)
      LEFT JOIN crossclause.project AS p
        ON (p.organisation_id, p.project_id) = (pc.organisation_id, pc.project_id)
      WHERE oc.organisation_id = $1
      GROUP BY oc.organisation_id, oc.client_id
      ORDER BY oc.name, oc.client_id
    `, [scope.organisationId])
    return rows
  })
}

export function listProjectClients(pool: Pool, scope: ProjectScope) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<Client>(`
      SELECT oc.client_id AS id, oc.name FROM crossclause.project_client AS pc
      JOIN crossclause.organisation_client AS oc USING (organisation_id, client_id)
      WHERE pc.organisation_id = $1 AND pc.project_id = $2 ORDER BY oc.name, oc.client_id
    `, [scope.organisationId, scope.projectId])
    return rows
  })
}

export async function createOrganisationClient(pool: Pool, scope: OrganisationScope, clientId: string, value: string) {
  const name = organisationName(value)
  if (!name || !validUuid(clientId)) return null
  return withOrganisationWrite(pool, scope, async client => {
    const keys = [scope.organisationId, clientId, scope.actorId, name]
    const created = await client.query<Client>(`
      INSERT INTO crossclause.organisation_client (organisation_id, client_id, created_by, name)
      SELECT $1::uuid, $2::uuid, $3::uuid, $4 WHERE EXISTS (
        SELECT FROM crossclause.membership WHERE organisation_id = $1 AND permission_role = 'owner'
      )
      ON CONFLICT (organisation_id, client_id) DO NOTHING
      RETURNING client_id AS id, name
    `, keys)
    if (created.rows[0]) return created.rows[0]
    const retry = await client.query<Client>(`
      SELECT oc.client_id AS id, oc.name FROM crossclause.organisation_client AS oc
      JOIN crossclause.membership AS m USING (organisation_id)
      WHERE oc.organisation_id = $1 AND oc.client_id = $2 AND oc.created_by = $3
        AND COALESCE((SELECT previous_name FROM crossclause.organisation_client_name_change AS h
          WHERE (h.organisation_id, h.client_id, h.version) = (oc.organisation_id, oc.client_id, 2)), oc.name) = $4
        AND m.permission_role = 'owner'
    `, keys)
    return retry.rows[0] ?? null
  })
}

export async function renameOrganisationClient(pool: Pool, scope: OrganisationScope, input: {
  clientId: string; requestId: string; base: number; name: string
}): Promise<"saved" | "conflict" | "unavailable"> {
  const { clientId, requestId, base } = input
  const name = organisationName(input.name)
  if (!name || !validUuid(clientId) || !validUuid(requestId) || !Number.isInteger(base) || base < 1 || base >= 2_147_483_647) {
    return "unavailable"
  }
  const keys = [scope.organisationId, clientId]
  return withOrganisationWrite(pool, scope, async client => {
    const current = await client.query<{ name: string; version: number; actorName: string }>(`
      SELECT oc.name, oc.name_version AS version, actor.display_name AS "actorName"
      FROM crossclause.organisation_client AS oc
      JOIN crossclause.membership AS owner ON owner.organisation_id = oc.organisation_id
      JOIN crossclause.account AS actor ON actor.account_id = owner.account_id
      WHERE (oc.organisation_id, oc.client_id) = ($1, $2) AND owner.account_id = $3
        AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL
      FOR UPDATE OF oc
    `, [...keys, scope.actorId])
    const record = current.rows[0]
    if (!record) return "unavailable"

    const retry = await client.query<{ version: number; name: string; actorId: string }>(`
      SELECT version, name, actor_id AS "actorId" FROM crossclause.organisation_client_name_change
      WHERE (organisation_id, client_id, request_id) = ($1, $2, $3)
    `, [...keys, requestId])
    const previous = retry.rows[0]
    if (previous) return previous.version === base + 1 && previous.name === name && previous.actorId === scope.actorId ? "saved" : "conflict"
    if (record.version !== base) return "conflict"
    if (record.name === name) return "saved"

    const changed = await client.query(`
      UPDATE crossclause.organisation_client SET name = $3, name_version = $4
      WHERE (organisation_id, client_id) = ($1, $2)
    `, [...keys, name, base + 1])
    if (changed.rowCount !== 1) return "unavailable"
    await client.query(`
      INSERT INTO crossclause.organisation_client_name_change
        (organisation_id, client_id, version, request_id, actor_id, actor_name, previous_name, name)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
    `, [...keys, base + 1, requestId, scope.actorId, record.actorName, record.name, name])
    return "saved"
  })
}

export async function linkProjectClient(pool: Pool, scope: ProjectScope, clientId: string) {
  if (!validUuid(scope.projectId) || !validUuid(clientId)) return false
  return withOrganisationWrite(pool, scope, async client => {
    const keys = [scope.organisationId, scope.projectId, clientId]
    const linked = await client.query(`
      INSERT INTO crossclause.project_client (organisation_id, project_id, client_id, linked_by)
      SELECT $1::uuid, $2::uuid, $3::uuid, $4::uuid
      WHERE EXISTS (SELECT FROM crossclause.membership WHERE organisation_id = $1 AND permission_role = 'owner')
        AND crossclause.project_is_active($1, $2)
        AND EXISTS (SELECT FROM crossclause.organisation_client WHERE organisation_id = $1 AND client_id = $3)
      ON CONFLICT (organisation_id, project_id, client_id) DO NOTHING
    `, [...keys, scope.actorId])
    if (linked.rowCount === 1) return true
    const retry = await client.query(`
      SELECT FROM crossclause.project_client AS pc JOIN crossclause.membership AS m USING (organisation_id)
      WHERE pc.organisation_id = $1 AND pc.project_id = $2 AND pc.client_id = $3 AND m.permission_role = 'owner'
        AND crossclause.project_is_active($1, $2)
    `, keys)
    return retry.rowCount === 1
  })
}
