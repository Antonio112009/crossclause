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

type OrganisationMember = { id: string; name: string; role: Organisation["role"]; joinedAt: Date }

export function listOrganisationMembers(pool: DatabasePool, scope: OrganisationScope): Promise<OrganisationMember[]> {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<OrganisationMember>(`
      SELECT account_id AS id, display_name AS name, permission_role AS role, joined_at AS "joinedAt"
      FROM crossclause.list_organisation_members($1)
    `, [scope.organisationId])
    return rows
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
