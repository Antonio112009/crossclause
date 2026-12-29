// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { hasConfirmedFactor, type AuthRuntime, type readSession } from "./auth.ts"
import { listOrganisations, validUuid, withOrganisationRead, withOrganisationWrite, type OrganisationScope } from "./organisations.ts"
import { projectEventCursor } from "./project-access-events.ts"

type Session = NonNullable<Awaited<ReturnType<typeof readSession>>>
type Policy = { required: boolean; version: number }
type PolicyEvent = Policy & {
  previous: boolean
  authorId: string
  authorName: string | null
  changedAt: Date
}

const historyPageSize = 25

export function permitsAccountSession(session: Session) {
  return !session.user.twoFactorEnabled || hasConfirmedFactor(session)
}

export async function organisationSessionAccess(runtime: AuthRuntime, session: Session, organisationId: string) {
  if (!validUuid(organisationId)) return "unavailable"
  if (hasConfirmedFactor(session)) return "allowed"
  if (session.user.twoFactorEnabled) return "second-factor"
  const policy = await readOrganisationTwoFactor(runtime.applicationPool, { organisationId, actorId: session.user.id })
  if (!policy) return "unavailable"
  return policy.required ? "second-factor" : "allowed"
}

/** Without a second factor, open enrolment only when it is the way to the requested page or to any organisation at all. */
export async function startsWithEnrolment(runtime: AuthRuntime, session: Session, destination?: string) {
  const organisationId = destination?.split(/[/?]/)[2]
  if (organisationId) return await organisationSessionAccess(runtime, session, organisationId) === "second-factor"
  const usable = await listOrganisations(runtime.applicationPool, session.user.id, false)
  return usable.length === 0 && (await listOrganisations(runtime.applicationPool, session.user.id, true)).length > 0
}

export function readOrganisationTwoFactor(pool: Pool, scope: OrganisationScope) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<Policy>(`
      SELECT two_factor_required AS required, two_factor_version AS version
      FROM crossclause.organisation WHERE organisation_id = $1
    `, [scope.organisationId])
    return rows[0] ?? null
  })
}

export function listOrganisationTwoFactorEvents(pool: Pool, scope: OrganisationScope, before: string | null) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<PolicyEvent>(`
      SELECT event.version, event.required, event.previous_required AS previous,
        event.author_id AS "authorId", member.display_name AS "authorName", event.changed_at AS "changedAt"
      FROM crossclause.organisation_two_factor_event AS event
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

export function updateOrganisationTwoFactor(pool: Pool, scope: OrganisationScope, version: number, required: boolean) {
  return withOrganisationWrite(pool, scope, async client => {
    const { rows } = await client.query<Policy>(`
      UPDATE crossclause.organisation AS organisation
      SET two_factor_required = $3, two_factor_version = two_factor_version + 1
      WHERE organisation_id = $1 AND two_factor_version = $2 AND two_factor_required IS DISTINCT FROM $3
        AND EXISTS (SELECT FROM crossclause.membership AS owner
          WHERE owner.organisation_id = organisation.organisation_id AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL)
      RETURNING two_factor_required AS required, two_factor_version AS version
    `, [scope.organisationId, version, required])
    if (rows[0]) return rows[0]
    const current = await client.query<Policy>(`
      SELECT two_factor_required AS required, two_factor_version AS version
      FROM crossclause.organisation AS organisation
      WHERE organisation_id = $1 AND two_factor_version IN ($2, $2 + 1) AND two_factor_required = $3
        AND EXISTS (SELECT FROM crossclause.membership AS owner
          WHERE owner.organisation_id = organisation.organisation_id AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL)
    `, [scope.organisationId, version, required])
    return current.rows[0] ?? null
  })
}
