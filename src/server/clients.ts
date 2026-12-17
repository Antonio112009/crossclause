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
      WHERE oc.organisation_id = $1 AND oc.client_id = $2 AND oc.created_by = $3 AND oc.name = $4
        AND m.permission_role = 'owner'
    `, keys)
    return retry.rows[0] ?? null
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
        AND EXISTS (SELECT FROM crossclause.project WHERE organisation_id = $1 AND project_id = $2)
        AND EXISTS (SELECT FROM crossclause.organisation_client WHERE organisation_id = $1 AND client_id = $3)
      ON CONFLICT (organisation_id, project_id, client_id) DO NOTHING
    `, [...keys, scope.actorId])
    if (linked.rowCount === 1) return true
    const retry = await client.query(`
      SELECT FROM crossclause.project_client AS pc JOIN crossclause.membership AS m USING (organisation_id)
      WHERE pc.organisation_id = $1 AND pc.project_id = $2 AND pc.client_id = $3 AND m.permission_role = 'owner'
    `, keys)
    return retry.rowCount === 1
  })
}
