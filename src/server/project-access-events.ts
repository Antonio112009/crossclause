// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { withOrganisationRead } from "./organisations.ts"
import type { ProjectScope } from "./projects.ts"

export const accessEventLabels = {
  invited: "Invitation created",
  accepted: "Invitation accepted",
  invitation_revoked: "Invitation revoked",
  access_removed: "Project access removed",
} as const

type ProjectAccessEvent = {
  id: string
  operation: keyof typeof accessEventLabels
  actorId: string
  actor: string
  resourceId: string
  request: string
  at: Date
}

const pageSize = 25

export function projectEventCursor(value: unknown) {
  return typeof value === "string" && /^[1-9]\d{0,18}$/.test(value) && BigInt(value) <= 9_223_372_036_854_775_807n
    ? value : null
}

export function listProjectAccessEvents(pool: Pool, scope: ProjectScope, before: string | null = null) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<ProjectAccessEvent>(`
      SELECT event_id::text AS id, operation, actor_id AS "actorId", actor_name AS actor,
        resource_id AS "resourceId", request_ref AS request, created_at AS at
      FROM crossclause.project_access_event
      WHERE organisation_id = $1 AND project_id = $2 AND ($3::bigint IS NULL OR event_id < $3::bigint)
      ORDER BY event_id DESC LIMIT $4
    `, [scope.organisationId, scope.projectId, projectEventCursor(before), pageSize + 1])
    return {
      events: rows.slice(0, pageSize),
      earlier: rows.length > pageSize ? rows[pageSize - 1].id : null,
    }
  })
}
