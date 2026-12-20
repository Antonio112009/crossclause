// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { validUuid, withOrganisationRead, withOrganisationWrite, type OrganisationScope } from "./organisations.ts"
import type { InvitationRole } from "./project-invitations.ts"

export type OwnershipDecision = "accepted" | "declined" | "withdrawn"
type Transfer = {
  id: string
  senderId: string
  sender: string
  recipientId: string
  recipient: string
  role: InvitationRole
  offeredAt: Date
  expiresAt: Date
  outcome: OwnershipDecision | null
  decidedAt: Date | null
  decisionRequestId: string | null
}

const transferFields = `
  offer_id AS id, sender_id AS "senderId", sender_name AS sender, recipient_id AS "recipientId",
  recipient_name AS recipient, recipient_role AS role, offered_at AS "offeredAt",
  offered_at + interval '24 hours' AS "expiresAt", outcome, decided_at AS "decidedAt", decision_request_id AS "decisionRequestId"
`

export function openOwnershipTransfer(pool: Pool, scope: OrganisationScope) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<Transfer>(`
      SELECT ${transferFields} FROM crossclause.organisation_ownership_transfer
      WHERE organisation_id = $1 AND outcome IS NULL AND offered_at + interval '24 hours' > now()
      ORDER BY offered_at DESC LIMIT 1
    `, [scope.organisationId])
    return rows[0] ?? null
  })
}

export function listOwnershipTransfers(pool: Pool, scope: OrganisationScope, before: string | null) {
  return withOrganisationRead(pool, scope, async client => {
    const pageSize = 25
    const { rows } = await client.query<Transfer>(`
      SELECT ${transferFields} FROM crossclause.organisation_ownership_transfer
      WHERE organisation_id = $1 AND (outcome IS NOT NULL OR offered_at + interval '24 hours' <= now())
        AND ($2::uuid IS NULL OR (offered_at, offer_id) < (
          SELECT offered_at, offer_id FROM crossclause.organisation_ownership_transfer
          WHERE organisation_id = $1 AND offer_id = $2))
      ORDER BY offered_at DESC, offer_id DESC LIMIT $3
    `, [scope.organisationId, before, pageSize + 1])
    return { events: rows.slice(0, pageSize), earlier: rows.length > pageSize ? rows[pageSize - 1].id : null }
  })
}

export async function offerOwnershipTransfer(pool: Pool, scope: OrganisationScope, input: {
  recipientId: string; version: string; roleEvent: string; requestId: string
}) {
  const { recipientId, version, roleEvent, requestId } = input
  if (![recipientId, requestId].every(validUuid) || !/^\d{1,15}(?:\.\d{1,6})?$/.test(version) ||
      !/^(?:0|[1-9]\d{0,18})$/.test(roleEvent) || BigInt(roleEvent) > 9_223_372_036_854_775_807n) return false
  return withOrganisationWrite(pool, scope, async client => {
    const { rows } = await client.query<{ offered: boolean }>(
      "SELECT crossclause.offer_organisation_ownership($1, $2, $3, $4, $5) AS offered",
      [scope.organisationId, recipientId, version, roleEvent, requestId],
    )
    return rows[0]?.offered === true
  })
}

export async function decideOwnershipTransfer(pool: Pool, scope: OrganisationScope, input: {
  id: string; decision: OwnershipDecision; requestId: string
}) {
  if (![input.id, input.requestId].every(validUuid)) return false
  return withOrganisationWrite(pool, scope, async client => {
    const { rows } = await client.query<{ decided: boolean }>(
      "SELECT crossclause.decide_organisation_ownership($1, $2, $3, $4) AS decided",
      [scope.organisationId, input.id, input.decision, input.requestId],
    )
    return rows[0]?.decided === true
  })
}
