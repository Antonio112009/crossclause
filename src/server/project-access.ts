// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { validUuid, withOrganisationRead, withOrganisationWrite } from "./organisations.ts"
import type { InvitationRole } from "./project-invitations.ts"
import type { ProjectScope } from "./projects.ts"

type ProjectPerson = { id: string; name: string; email: string; role: InvitationRole; grantVersion: string }

export function listProjectAccess(pool: Pool, scope: ProjectScope): Promise<ProjectPerson[]> {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<ProjectPerson>(`
      SELECT account_id AS id, display_name AS name, email, permission_role AS role, grant_version AS "grantVersion"
      FROM crossclause.list_project_access($1, $2)
    `, [scope.organisationId, scope.projectId])
    return rows
  })
}

export async function revokeProjectAccess(pool: Pool, scope: ProjectScope, accountId: string, version: string) {
  if (!validUuid(scope.projectId) || !validUuid(accountId) || !/^\d{1,15}(?:\.\d{1,6})?$/.test(version)) return false
  return withOrganisationWrite(pool, scope, async client => {
    const { rows } = await client.query<{ revoked: boolean }>(
      "SELECT crossclause.revoke_project_access($1, $2, $3, $4) AS revoked",
      [scope.organisationId, scope.projectId, accountId, version],
    )
    return rows[0]?.revoked === true
  })
}
