// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool, PoolClient } from "pg"
import { validUuid, withOrganisationRead, withOrganisationWrite, type OrganisationScope } from "./organisations.ts"

type SharingOrganisation = { id: string; name: string; version: number; actorName: string }
type CopyPolicy = { source: SharingOrganisation; destination: SharingOrganisation }
type SourceClient = { name: string; version: number }

export type ClientNameCopy = {
  clientId: string
  destinationId: string
  requestId: string
  nameVersion: number
  sourceVersion: number
  destinationVersion: number
}

function selectOrganisation(client: PoolClient, organisationId: string) {
  return client.query("SELECT set_config('crossclause.organisation_id', $1, true)", [organisationId])
}

function validPair(source: string, destination: string) {
  return validUuid(source) && validUuid(destination) && source.toLowerCase() !== destination.toLowerCase()
}

async function lockCopyPolicy(client: PoolClient, scope: OrganisationScope, destinationId: string, factorConfirmed: boolean) {
  const sourceId = scope.organisationId.toLowerCase()
  const targetId = destinationId.toLowerCase()
  const sharing = new Map<string, SharingOrganisation>()
  // Hold both scoped policy rows until the transaction completes, in the same order in either direction.
  for (const id of [sourceId, targetId].sort()) {
    await selectOrganisation(client, id)
    const { rows } = await client.query<SharingOrganisation>(`
      SELECT organisation.organisation_id AS id, organisation.name, organisation.isolation_version AS version,
        actor.display_name AS "actorName"
      FROM crossclause.organisation AS organisation
      JOIN crossclause.membership AS owner USING (organisation_id)
      JOIN crossclause.account AS actor ON actor.account_id = owner.account_id AND actor.auth_user_id = owner.account_id
      WHERE organisation.organisation_id = $1 AND owner.account_id = $2 AND owner.permission_role = 'owner'
        AND owner.revoked_at IS NULL AND NOT organisation.isolated
        AND ($3::boolean OR NOT organisation.two_factor_required)
      FOR SHARE OF organisation
    `, [id, scope.actorId, factorConfirmed])
    if (!rows[0]) return null
    sharing.set(id, rows[0])
  }
  const source = sharing.get(sourceId)
  const destination = sharing.get(targetId)
  return source && destination ? { source, destination } : null
}

async function readSourceClient(client: PoolClient, organisationId: string, clientId: string) {
  await selectOrganisation(client, organisationId)
  const { rows } = await client.query<SourceClient>(`
    SELECT name, name_version AS version FROM crossclause.organisation_client
    WHERE organisation_id = $1 AND client_id = $2
    FOR SHARE
  `, [organisationId, clientId])
  return rows[0] ?? null
}

export function previewClientNameCopy(pool: Pool, scope: OrganisationScope, clientId: string,
  destinationId: string, factorConfirmed: boolean) {
  if (!validPair(scope.organisationId, destinationId) || !validUuid(clientId)) return null
  return withOrganisationWrite(pool, scope, async client => {
    const policy = await lockCopyPolicy(client, scope, destinationId, factorConfirmed)
    if (!policy) return null
    const record = await readSourceClient(client, policy.source.id, clientId)
    if (!record) return null
    return {
      name: record.name, nameVersion: record.version,
      source: { name: policy.source.name, version: policy.source.version },
      destination: { id: policy.destination.id, name: policy.destination.name, version: policy.destination.version },
    }
  })
}

async function copiedRequest(client: PoolClient, policy: CopyPolicy, actorId: string, input: ClientNameCopy) {
  const { rows } = await client.query<{ matches: boolean }>(`
    SELECT (source_organisation_id, source_client_id, source_name_version, source_isolation_version,
      destination_isolation_version, actor_id) = ($3::uuid, $4::uuid, $5::integer, $6::integer, $7::integer, $8::uuid) AS matches
    FROM crossclause.client_name_copy WHERE organisation_id = $1 AND client_id = $2
  `, [policy.destination.id, input.requestId, policy.source.id, input.clientId, input.nameVersion,
    input.sourceVersion, input.destinationVersion, actorId])
  return rows[0]?.matches
}

export async function copyClientName(pool: Pool, scope: OrganisationScope, input: ClientNameCopy, factorConfirmed: boolean) {
  const { clientId, destinationId, requestId, nameVersion, sourceVersion, destinationVersion } = input
  if (!validPair(scope.organisationId, destinationId) || ![clientId, requestId].every(validUuid) ||
    ![nameVersion, sourceVersion, destinationVersion].every(value => Number.isInteger(value) && value > 0 && value <= 2_147_483_647)) {
    return "unavailable"
  }
  return withOrganisationWrite(pool, scope, async client => {
    const policy = await lockCopyPolicy(client, scope, destinationId, factorConfirmed)
    if (!policy) return "unavailable"
    if (policy.source.version !== sourceVersion || policy.destination.version !== destinationVersion) return "stale"
    await selectOrganisation(client, policy.destination.id)
    const previous = await copiedRequest(client, policy, scope.actorId, input)
    if (previous !== undefined) return previous ? "saved" : "stale"

    const record = await readSourceClient(client, policy.source.id, clientId)
    if (!record || record.version !== nameVersion) return "stale"
    await selectOrganisation(client, policy.destination.id)
    const inserted = await client.query(`
      INSERT INTO crossclause.organisation_client (organisation_id, client_id, created_by, name)
      VALUES ($1, $2, $3, $4) ON CONFLICT (organisation_id, client_id) DO NOTHING
    `, [policy.destination.id, requestId, scope.actorId, record.name])
    if (!inserted.rowCount) return await copiedRequest(client, policy, scope.actorId, input) ? "saved" : "stale"

    await client.query(`
      INSERT INTO crossclause.client_name_copy (organisation_id, client_id, source_organisation_id, source_client_id,
        source_name_version, source_isolation_version, destination_isolation_version, actor_id, actor_name)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
    `, [policy.destination.id, requestId, policy.source.id, clientId, nameVersion, sourceVersion, destinationVersion,
      scope.actorId, policy.destination.actorName])
    return "saved"
  })
}

export function listClientNameCopies(pool: Pool, scope: OrganisationScope) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<{ clientId: string; actor: string; copiedAt: Date }>(`
      SELECT client_id AS "clientId", actor_name AS actor, copied_at AS "copiedAt"
      FROM crossclause.client_name_copy WHERE organisation_id = $1
    `, [scope.organisationId])
    return new Map(rows.map(row => [row.clientId, row]))
  })
}
