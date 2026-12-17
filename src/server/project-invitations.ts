// SPDX-License-Identifier: AGPL-3.0-only
import { createHash, createHmac, randomUUID } from "node:crypto"
import { hashPassword } from "better-auth/crypto"
import type { Pool } from "pg"
import { accountEmail, accountName, accountPassword } from "./credentials.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite, type OrganisationScope } from "./organisations.ts"

export const invitationRoles = ["editor", "reviewer", "reader"] as const
export type InvitationRole = (typeof invitationRoles)[number]
type ProjectScope = OrganisationScope & { projectId: string }
type Invitation = { id: string; email: string; role: InvitationRole; expiresAt: Date }
type Destination = { organisationId: string; projectId: string }

export function invitationRole(value: unknown): InvitationRole | undefined {
  return invitationRoles.find(role => role === value)
}

function tokenDigest(value: unknown) {
  if (typeof value !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(value)) return null
  return createHash("sha256").update(value).digest()
}

export async function issueProjectInvitation(pool: Pool, secret: string, scope: ProjectScope, input: {
  id: string; email: string; role: InvitationRole
}) {
  const email = accountEmail(input.email)
  if (!email || !invitationRole(input.role) || !validUuid(input.id) || !validUuid(scope.projectId)) return null
  const { organisationId, projectId, actorId } = scope
  const token = createHmac("sha256", secret)
    .update(JSON.stringify(["project-invitation", organisationId, projectId, actorId, input.id, email, input.role]))
    .digest("base64url")
  const digest = tokenDigest(token)
  return withOrganisationWrite(pool, scope, async client => {
    await client.query(`
      INSERT INTO crossclause.project_invitation
        (invitation_id, organisation_id, project_id, invited_by, recipient_email, permission_role, token_digest)
      SELECT $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6, $7
      WHERE EXISTS (
        SELECT FROM crossclause.membership
        WHERE organisation_id = $2 AND account_id = $4 AND permission_role = 'owner'
      )
      AND EXISTS (
        SELECT FROM crossclause.project WHERE organisation_id = $2 AND project_id = $3
      )
      ON CONFLICT DO NOTHING
    `, [input.id, organisationId, projectId, actorId, email, input.role, digest])
    // A concurrent retry may have won the insert since the first statement began.
    const { rows } = await client.query<{ expiresAt: Date }>(`
      SELECT expires_at AS "expiresAt" FROM crossclause.project_invitation
      WHERE invitation_id = $1 AND organisation_id = $2 AND project_id = $3
        AND invited_by = $4 AND recipient_email = $5 AND permission_role = $6 AND token_digest = $7
        AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now()
    `, [input.id, organisationId, projectId, actorId, email, input.role, digest])
    return rows[0] ? { token, expiresAt: rows[0].expiresAt } : null
  })
}

export function listProjectInvitations(pool: Pool, scope: ProjectScope): Promise<Invitation[]> {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<Invitation>(`
      SELECT invitation_id AS id, recipient_email AS email, permission_role AS role, expires_at AS "expiresAt"
      FROM crossclause.project_invitation
      WHERE organisation_id = $1 AND project_id = $2
        AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now()
      ORDER BY created_at DESC, invitation_id
    `, [scope.organisationId, scope.projectId])
    return rows
  })
}

export async function revokeProjectInvitation(pool: Pool, scope: ProjectScope, id: string) {
  if (!validUuid(id) || !validUuid(scope.projectId)) return false
  return withOrganisationWrite(pool, scope, async client => {
    const result = await client.query(`
      UPDATE crossclause.project_invitation SET revoked_at = now()
      WHERE organisation_id = $1 AND project_id = $2 AND invitation_id = $3
        AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now()
    `, [scope.organisationId, scope.projectId, id])
    return result.rowCount === 1
  })
}

export async function acceptProjectInvitation(pool: Pool, token: unknown, actorId: string): Promise<Destination | null> {
  const digest = tokenDigest(token)
  if (!digest || !validUuid(actorId)) return null
  const { rows } = await pool.query<Destination>(`
    SELECT organisation_id AS "organisationId", project_id AS "projectId"
    FROM crossclause.redeem_project_invitation($1, $2)
  `, [digest, actorId])
  return rows[0] ?? null
}

export async function registerProjectInvitee(pool: Pool, token: unknown, details: {
  email: unknown; name: unknown; password: unknown
}): Promise<Destination | null> {
  const digest = tokenDigest(token)
  const email = accountEmail(details.email)
  const name = accountName(details.name)
  const { password } = details
  if (!digest || !email || !name || !accountPassword(password)) return null
  // Only a live invitation for a new identity authorises the expensive password hash.
  const { rows: eligibility } = await pool.query<{ eligible: boolean }>(
    'SELECT crossclause.invitation_allows_signup($1, $2) AS eligible', [digest, email],
  )
  if (!eligibility[0]?.eligible) return null
  const { rows } = await pool.query<Destination>(`
    SELECT organisation_id AS "organisationId", project_id AS "projectId"
    FROM crossclause.redeem_project_invitation($1, $2, $3, $4, $5)
  `, [digest, randomUUID(), email, name, await hashPassword(password)])
  return rows[0] ?? null
}
