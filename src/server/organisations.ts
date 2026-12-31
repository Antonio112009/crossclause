// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool, PoolClient } from "pg"
import { reportFailure } from "./diagnostics.ts"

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
  mode: "read" | "write" | "snapshot",
  operation: (client: PoolClient) => Promise<T>,
): Promise<T> {
  if (!uuid.test(actorId) || (organisationId !== null && !uuid.test(organisationId))) {
    throw Error("Invalid organisation scope")
  }
  const client = await pool.connect().catch(error => {
    reportFailure("database", error)
    throw error
  })
  let destroy = false
  try {
    await client.query(mode === "snapshot" ? "BEGIN ISOLATION LEVEL REPEATABLE READ, READ ONLY"
      : mode === "write" ? "BEGIN READ WRITE" : "BEGIN READ ONLY")
    await client.query(
      "SELECT set_config('crossclause.actor_id', $1, true), set_config('crossclause.organisation_id', $2, true)",
      [actorId, organisationId ?? ""],
    )
    const result = await operation(client)
    await client.query("COMMIT")
    return result
  } catch (error) {
    reportFailure("database", error)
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
  mode: "read" | "snapshot" = "read",
) {
  return withContext(pool, scope.actorId, scope.organisationId, mode === "snapshot" ? "snapshot" : "read", read)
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

type OrganisationMember = { id: string; name: string; role: Organisation["role"]; joinedAt: Date; version: string; roleEvent: string }

export function listOrganisationMembers(pool: DatabasePool, scope: OrganisationScope): Promise<OrganisationMember[]> {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<OrganisationMember>(`
      SELECT member.account_id AS id, member.display_name AS name, member.permission_role AS role, member.joined_at AS "joinedAt",
        extract(epoch FROM member.joined_at)::text AS version, coalesce(latest.event_id, 0)::text AS "roleEvent"
      FROM crossclause.list_organisation_members($1) AS member
      LEFT JOIN LATERAL (
        SELECT history.event_id FROM crossclause.organisation_member_role_change AS history
        WHERE history.organisation_id = $1 AND history.affected_id = member.account_id
        ORDER BY history.event_id DESC LIMIT 1
      ) AS latest ON true
      ORDER BY (member.permission_role = 'owner') DESC, member.display_name, member.account_id
    `, [scope.organisationId])
    return rows
  })
}

export type MemberRoleChangeResult = "saved" | "stale" | "unavailable"

export function changeOrganisationMemberRole(pool: DatabasePool, scope: OrganisationScope, input: {
  accountId: string; version: string; roleEvent: string; requestId: string; role: unknown
}): Promise<MemberRoleChangeResult> {
  const { accountId, version, roleEvent, requestId, role } = input
  if (![accountId, requestId].every(validUuid) || !/^\d{1,15}(?:\.\d{1,6})?$/.test(version) ||
    !/^(?:0|[1-9]\d{0,18})$/.test(roleEvent) || BigInt(roleEvent) > 9_223_372_036_854_775_807n ||
    typeof role !== "string") return Promise.resolve("unavailable")
  return withOrganisationWrite(pool, scope, async client => {
    const { rows } = await client.query<{ result: MemberRoleChangeResult }>(
      "SELECT crossclause.change_organisation_member_role($1, $2, $3, $4, $5, $6) AS result",
      [scope.organisationId, accountId, version, roleEvent, role, requestId],
    )
    return rows[0]?.result ?? "unavailable"
  })
}

type MemberRoleChange = {
  id: string; affected: string; actor: string; requestId: string; joinedAt: Date; at: Date
  previousRole: Exclude<Organisation["role"], "owner">
  nextRole: Exclude<Organisation["role"], "owner">
}

export function listMembershipRoleChanges(pool: DatabasePool, scope: OrganisationScope, before: string | null) {
  return withOrganisationRead(pool, scope, async client => {
    const pageSize = 25
    const { rows } = await client.query<MemberRoleChange>(`
      SELECT event_id::text AS id, request_id AS "requestId", affected_name AS affected, actor_name AS actor,
        membership_joined_at AS "joinedAt", previous_role AS "previousRole", next_role AS "nextRole", created_at AS at
      FROM crossclause.organisation_member_role_change
      WHERE organisation_id = $1 AND ($2::bigint IS NULL OR event_id < $2::bigint)
      ORDER BY event_id DESC LIMIT $3
    `, [scope.organisationId, before, pageSize + 1])
    return { events: rows.slice(0, pageSize), earlier: rows.length > pageSize ? rows[pageSize - 1].id : null }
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
