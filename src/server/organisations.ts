// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool, PoolClient } from "pg"

type DatabasePool = Pick<Pool, "connect">

export type OrganisationScope = {
  actorId: string
  organisationId: string
}

export type Organisation = {
  id: string
  name: string
  isolated: boolean
  role: "owner" | "editor" | "reviewer" | "reader"
}

export const organisationNameLimit = 200
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

export const validUuid = (id: string) => uuid.test(id)

export function organisationName(value: unknown) {
  if (typeof value !== "string") return null
  const name = value.trim()
  return name && name.length <= organisationNameLimit && !name.includes("\0") ? name : null
}

async function withContext<T>(
  pool: DatabasePool,
  actorId: string,
  organisationId: string | null,
  mode: "read" | "write",
  operation: (client: PoolClient) => Promise<T>,
): Promise<T> {
  if (!uuid.test(actorId) || (organisationId !== null && !uuid.test(organisationId))) {
    throw Error("Invalid organisation scope")
  }
  const client = await pool.connect()
  let destroy = false
  try {
    await client.query(mode === "read" ? "BEGIN READ ONLY" : "BEGIN READ WRITE")
    await client.query(
      "SELECT set_config('crossclause.actor_id', $1, true), set_config('crossclause.organisation_id', $2, true)",
      [actorId, organisationId ?? ""],
    )
    const result = await operation(client)
    await client.query("COMMIT")
    return result
  } catch (error) {
    try {
      await client.query("ROLLBACK")
    } catch {
      destroy = true
    }
    throw error
  } finally {
    client.release(destroy)
  }
}

// App callers must build this scope from server-verified identity and the requested organisation.
export function withOrganisationRead<T>(
  pool: DatabasePool,
  scope: OrganisationScope,
  read: (client: PoolClient) => Promise<T>,
) {
  return withContext(pool, scope.actorId, scope.organisationId, "read", read)
}

export function withOrganisationWrite<T>(
  pool: DatabasePool,
  scope: OrganisationScope,
  write: (client: PoolClient) => Promise<T>,
) {
  return withContext(pool, scope.actorId, scope.organisationId, "write", write)
}

export function listOrganisations(pool: DatabasePool, actorId: string, factorConfirmed = true): Promise<Organisation[]> {
  return withContext(pool, actorId, null, "read", async client => {
    const result = await client.query<Organisation>(`
      SELECT id, name, isolated, role FROM crossclause.visible_organisations($1)
      ORDER BY name, id
    `, [factorConfirmed])
    return result.rows
  })
}

export async function createOrganisation(pool: DatabasePool, scope: OrganisationScope, value: string, factorRequired = true): Promise<Organisation | null> {
  const name = organisationName(value)
  if (!name) throw Error("Invalid organisation name")
  return withOrganisationWrite(pool, scope, async client => {
    const result = await client.query<Organisation>(`
      SELECT id, name, isolated, role FROM crossclause.create_isolated_organisation($1, $2, $3)
    `, [scope.organisationId, name, factorRequired])
    return result.rows[0] ?? null
  })
}

type OrganisationMember = { id: string; name: string; role: Organisation["role"]; joinedAt: Date; version: string }

export function listOrganisationMembers(pool: DatabasePool, scope: OrganisationScope): Promise<OrganisationMember[]> {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<OrganisationMember>(`
      SELECT account_id AS id, display_name AS name, permission_role AS role, joined_at AS "joinedAt",
        extract(epoch FROM joined_at)::text AS version
      FROM crossclause.list_organisation_members($1)
    `, [scope.organisationId])
    return rows
  })
}

export function revokeOrganisationMember(pool: DatabasePool, scope: OrganisationScope, input: {
  accountId: string; version: string; requestId: string
}) {
  const { accountId, version, requestId } = input
  if (![accountId, requestId].every(validUuid) || !/^\d{1,15}(?:\.\d{1,6})?$/.test(version)) return Promise.resolve(false)
  return withOrganisationWrite(pool, scope, async client => {
    const { rows } = await client.query<{ removed: boolean }>(
      "SELECT crossclause.revoke_organisation_member($1, $2, $3, $4) AS removed",
      [scope.organisationId, accountId, version, requestId],
    )
    return rows[0]?.removed === true
  })
}

export function restoreOrganisationMember(pool: DatabasePool, scope: OrganisationScope, input: {
  removalId: string; requestId: string
}) {
  return withOrganisationWrite(pool, scope, async client => {
    const { rows } = await client.query<{ restored: boolean }>(
      "SELECT crossclause.restore_organisation_member($1, $2, $3) AS restored",
      [scope.organisationId, input.removalId, input.requestId],
    )
    return rows[0]?.restored === true
  })
}

type MembershipRevocation = {
  id: string
  requestId: string
  actorId: string
  actor: string
  affectedId: string
  affected: string
  role: Exclude<Organisation["role"], "owner">
  joinedAt: Date
  at: Date
  restoredAt: Date | null
  restoredBy: string | null
  restoredById: string | null
  restorationRequestId: string | null
}

export function listMembershipRevocations(pool: DatabasePool, scope: OrganisationScope, before: string | null) {
  return withOrganisationRead(pool, scope, async client => {
    const pageSize = 25
    const { rows } = await client.query<MembershipRevocation>(`
      SELECT removal.event_id::text AS id, removal.request_id AS "requestId", removal.actor_id AS "actorId",
        removal.actor_name AS actor, removal.affected_id AS "affectedId", removal.affected_name AS affected,
        removal.affected_role AS role, removal.membership_joined_at AS "joinedAt", removal.created_at AS at,
        restoration.created_at AS "restoredAt", restoration.actor_name AS "restoredBy",
        restoration.actor_id AS "restoredById", restoration.request_id AS "restorationRequestId"
      FROM crossclause.organisation_member_revocation AS removal
      LEFT JOIN crossclause.organisation_member_restoration AS restoration
        ON restoration.organisation_id = removal.organisation_id AND restoration.removal_event_id = removal.event_id
      WHERE removal.organisation_id = $1 AND ($2::bigint IS NULL OR removal.event_id < $2::bigint)
      ORDER BY removal.event_id DESC LIMIT $3
    `, [scope.organisationId, before, pageSize + 1])
    return { events: rows.slice(0, pageSize), earlier: rows.length > pageSize ? rows[pageSize - 1].id : null }
  })
}

export function readOrganisation(pool: DatabasePool, scope: OrganisationScope): Promise<Organisation | null> {
  const { actorId, organisationId } = scope
  return withOrganisationRead(pool, { actorId, organisationId }, async client => {
    const result = await client.query<Organisation>(`
      SELECT o.organisation_id AS id, o.name, o.isolated, m.permission_role AS role
      FROM crossclause.organisation AS o
      JOIN crossclause.membership AS m USING (organisation_id)
      JOIN crossclause.account AS actor ON actor.account_id = m.account_id
      WHERE o.organisation_id = $1 AND m.account_id = $2 AND actor.auth_user_id = $2
    `, [organisationId, actorId])
    return result.rows[0] ?? null
  })
}
