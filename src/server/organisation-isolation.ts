// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool, PoolClient } from "pg"
import { withOrganisationRead, withOrganisationWrite, type OrganisationScope } from "./organisations.ts"

type IsolationSetting = { isolated: boolean; version: number }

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
