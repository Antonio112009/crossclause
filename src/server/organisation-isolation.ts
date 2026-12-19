// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool, PoolClient } from "pg"
import { withOrganisationRead, withOrganisationWrite, type OrganisationScope } from "./organisations.ts"
import { projectEventCursor } from "./project-access-events.ts"

type IsolationSetting = { isolated: boolean; version: number }

type IsolationEvent = IsolationSetting & {
  previous: boolean
  authorId: string
  authorName: string | null
  changedAt: Date
}

const historyPageSize = 25

const ownsOrganisation = `EXISTS (
  SELECT FROM crossclause.membership AS owner
  WHERE owner.organisation_id = organisation.organisation_id AND owner.permission_role = 'owner'
)`

async function readSetting(client: PoolClient, organisationId: string) {
  const { rows } = await client.query<IsolationSetting>(`
    SELECT isolated, isolation_version AS version FROM crossclause.organisation
    WHERE organisation_id = $1 AND ${ownsOrganisation}
  `, [organisationId])
  return rows[0] ?? null
}

export function readOrganisationIsolation(pool: Pool, scope: OrganisationScope) {
  return withOrganisationRead(pool, scope, client => readSetting(client, scope.organisationId))
}

export function listOrganisationIsolationEvents(pool: Pool, scope: OrganisationScope, before: string | null) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<IsolationEvent>(`
      SELECT event.version, event.isolated, event.previous_isolated AS previous,
        event.author_id AS "authorId", member.display_name AS "authorName", event.changed_at AS "changedAt"
      FROM crossclause.organisation_isolation_event AS event
      LEFT JOIN crossclause.list_organisation_members($1) AS member ON member.account_id = event.author_id
      WHERE event.organisation_id = $1 AND ($2::bigint IS NULL OR event.version < $2)
      ORDER BY event.version DESC LIMIT $3
    `, [scope.organisationId, projectEventCursor(before), historyPageSize + 1])
    return {
      events: rows.slice(0, historyPageSize),
      earlier: rows.length > historyPageSize ? rows[historyPageSize - 1].version : null,
    }
  })
}

export async function changeOrganisationIsolation(pool: Pool, scope: OrganisationScope, expected: number, isolated: boolean) {
  if (!Number.isInteger(expected) || expected < 1 || expected >= 2_147_483_647 || typeof isolated !== "boolean") {
    return "unavailable"
  }
  return withOrganisationWrite(pool, scope, async client => {
    const changed = await client.query(`
      UPDATE crossclause.organisation SET isolated = $3, isolation_version = isolation_version + 1
      WHERE organisation_id = $1 AND isolation_version = $2 AND isolated <> $3
        AND ${ownsOrganisation}
    `, [scope.organisationId, expected, isolated])
    if (changed.rowCount === 1) return "saved"

    const current = await readSetting(client, scope.organisationId)
    if (!current) return "unavailable"
    if (current.isolated === isolated && (current.version === expected || current.version === expected + 1)) return "saved"
    return "conflict"
  })
}
