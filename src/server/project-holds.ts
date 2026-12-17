// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { noteText } from "../lib/clause-notes.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite } from "./organisations.ts"
import type { ProjectScope } from "./projects.ts"

export const holdReasonLimit = 1000

type HoldEvent = { version: number; active: boolean; reason: string; author: string; recordedAt: Date }
const ownerProject = `
  SELECT FROM crossclause.project AS project
  JOIN crossclause.membership AS owner USING (organisation_id)
  WHERE project.organisation_id = $1 AND project.project_id = $2 AND owner.account_id = $3
    AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL`

export function listProjectHolds(pool: Pool, scope: ProjectScope) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<HoldEvent>(`
      SELECT version, active, reason, author_name AS author, recorded_at AS "recordedAt"
      FROM crossclause.project_preservation_hold_event
      WHERE organisation_id = $1 AND project_id = $2
      ORDER BY version DESC
    `, [scope.organisationId, scope.projectId])
    return rows
  })
}

export async function saveProjectHold(pool: Pool, scope: ProjectScope, input: {
  base: number; requestId: string; active: boolean; reason: unknown
}) {
  const { base, requestId, active } = input
  const reason = noteText(input.reason)
  if (!reason || reason.length > holdReasonLimit) return "invalid"
  if (!validUuid(requestId) || !validUuid(scope.projectId) || !Number.isInteger(base) || base < 0 ||
    base >= 2_147_483_647 || typeof active !== "boolean" || active !== (base % 2 === 0)) return "unavailable"
  const values = [scope.organisationId, scope.projectId, scope.actorId, base, requestId, active, reason]
  return withOrganisationWrite(pool, scope, async client => {
    const inserted = await client.query(`
      INSERT INTO crossclause.project_preservation_hold_event
        (organisation_id, project_id, recorded_by, version, request_id, active, reason, author_name)
      SELECT $1::uuid, $2::uuid, actor.account_id, $4::integer + 1, $5::uuid, $6::boolean, $7::text, actor.display_name
      FROM crossclause.account AS actor
      WHERE actor.account_id = $3 AND actor.auth_user_id = $3 AND EXISTS (${ownerProject})
        AND COALESCE((SELECT max(version) FROM crossclause.project_preservation_hold_event
          WHERE organisation_id = $1 AND project_id = $2), 0) = $4
      ON CONFLICT DO NOTHING
    `, values)
    if (inserted.rowCount) return "saved"
    const { rows } = await client.query<{ authorised: boolean; sameRequest: boolean }>(`
      SELECT EXISTS (${ownerProject}) AS authorised, EXISTS (
        SELECT FROM crossclause.project_preservation_hold_event
        WHERE organisation_id = $1 AND project_id = $2 AND recorded_by = $3 AND version = $4::integer + 1
          AND request_id = $5 AND active = $6 AND reason = $7
      ) AS "sameRequest"
    `, values)
    if (!rows[0].authorised) return "unavailable"
    return rows[0].sameRequest ? "saved" : "conflict"
  })
}
