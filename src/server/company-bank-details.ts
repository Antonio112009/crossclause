// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import type { ContractScope } from "./contracts.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite, type OrganisationScope } from "./organisations.ts"

export const bankInstructionsLimit = 800

type BankDetails = { version: number; instructions: string; recordedAt: Date }
export type BankDetailsPermission = "view" | "include"
type BankAccess = { id: string; name: string; role: "editor" | "reviewer" | "reader"; membership: string; event: string; allowed: boolean }
type BankAccessChange = { id: string; recipient: string; actor: string; permission: BankDetailsPermission;
  allowed: boolean; at: Date; requestId: string }

export function canReadCompanyBankDetails(pool: Pool, scope: OrganisationScope) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<{ allowed: boolean }>(
      "SELECT crossclause.can_read_current_company_bank_details($1) AS allowed", [scope.organisationId],
    )
    return rows[0]?.allowed === true
  })
}

export function canIncludeCompanyBankDetails(pool: Pool, scope: OrganisationScope) {
  return withOrganisationRead(pool, scope, async client => {
    const { rowCount } = await client.query("SELECT WHERE crossclause.can_include_company_bank_details($1)", [scope.organisationId])
    return rowCount === 1
  })
}

export function readBankDetailsForInclusion(pool: Pool, scope: ContractScope) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<{ revision: number; version: number | null; instructions: string | null }>(`
      SELECT contract.head_revision AS revision, details.version, details.instructions
      FROM crossclause.contract AS contract
      LEFT JOIN LATERAL crossclause.read_current_company_bank_details($1) AS details ON true
      WHERE (contract.organisation_id, contract.project_id, contract.contract_id) = ($1, $2, $3)
        AND crossclause.can_edit_project($1, $2) AND crossclause.can_include_company_bank_details($1)
    `, [scope.organisationId, scope.projectId, scope.contractId])
    return rows[0] ?? null
  })
}

export function readCompanyBankDetails(pool: Pool, scope: OrganisationScope, version: number | null) {
  return withOrganisationRead(pool, scope, async client => {
    const result = version === null
      ? await client.query<BankDetails>(`SELECT version, instructions, recorded_at AS "recordedAt"
          FROM crossclause.read_current_company_bank_details($1)`, [scope.organisationId])
      : await client.query<BankDetails>(`SELECT version, instructions, recorded_at AS "recordedAt"
          FROM crossclause.company_bank_details_version WHERE organisation_id = $1 AND version = $2`, [scope.organisationId, version])
    return result.rows[0] ?? null
  })
}

export async function saveCompanyBankDetails(pool: Pool, scope: OrganisationScope, input: {
  base: number; requestId: string; instructions: unknown
}): Promise<"saved" | "stale" | "invalid" | "unavailable"> {
  const { base, requestId } = input
  if (!validUuid(requestId) || !Number.isInteger(base) || base < 0 || base >= 2_147_483_647) return "unavailable"
  if (typeof input.instructions !== "string") return "invalid"
  const instructions = input.instructions.replace(/\r\n?/g, "\n").trim()
  if (instructions.length > bankInstructionsLimit || /[\u0000-\u0009\u000b-\u001f\u007f-\u009f]/u.test(instructions)) return "invalid"

  const { organisationId, actorId } = scope
  return withOrganisationWrite(pool, scope, async client => {
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('organisation-member-revocation:' || $1, 0))", [organisationId])
    const owner = await client.query(`SELECT FROM crossclause.membership
      WHERE organisation_id = $1 AND account_id = $2 AND permission_role = 'owner' AND revoked_at IS NULL`,
    [organisationId, actorId])
    if (!owner.rowCount) return "unavailable"

    const result = await client.query(`
      INSERT INTO crossclause.company_bank_details_version (organisation_id, version, request_id, recorded_by, instructions)
      SELECT $1::uuid, $2::integer + 1, $3::uuid, $4::uuid, $5
      WHERE $2 = coalesce((SELECT max(version) FROM crossclause.company_bank_details_version WHERE organisation_id = $1), 0)
      ON CONFLICT DO NOTHING
    `, [organisationId, base, requestId, actorId, instructions])
    if (result.rowCount) return "saved"

    const previous = await client.query(`SELECT FROM crossclause.company_bank_details_version
      WHERE (organisation_id, version, request_id, recorded_by, instructions) = ($1, $2, $3, $4, $5)`,
    [organisationId, base + 1, requestId, actorId, instructions])
    return previous.rowCount ? "saved" : "stale"
  })
}

export function changeCompanyBankView(pool: Pool, scope: OrganisationScope, input: {
  id: string; membership: string; event: string; requestId: string; allowed: boolean
}) {
  return changeCompanyBankAccess(pool, scope, { ...input, permission: "view" })
}

export async function changeCompanyBankAccess(pool: Pool, scope: OrganisationScope, input: {
  id: string; membership: string; event: string; requestId: string; allowed: boolean; permission: BankDetailsPermission
}) {
  const { id, membership, event, requestId, allowed, permission } = input
  if (![id, requestId].every(validUuid) || !/^\d{1,15}(?:\.\d{1,6})?$/.test(membership) ||
    !/^(?:0|[1-9]\d{0,18})$/.test(event) || BigInt(event) > 9_223_372_036_854_775_807n) return false
  return withOrganisationWrite(pool, scope, async client => {
    const { rows } = await client.query<{ saved: boolean }>(
      "SELECT crossclause.change_company_bank_access($1, $2, $3, $4, $5, $6, $7) AS saved",
      [scope.organisationId, id, membership, event, allowed, requestId, permission],
    )
    return rows[0]?.saved === true
  })
}

export function listCompanyBankViewPermissions(pool: Pool, scope: OrganisationScope, permission: BankDetailsPermission = "view") {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<BankAccess>(`
      SELECT member.account_id AS id, member.display_name AS name, member.permission_role AS role,
        extract(epoch FROM member.joined_at)::text AS membership,
        coalesce(latest.event_id, 0)::text AS event, coalesce(latest.allowed, false) AS allowed
      FROM crossclause.list_organisation_members($1) AS member
      LEFT JOIN LATERAL (
        SELECT change.event_id, change.allowed FROM crossclause.company_bank_view_change AS change
        WHERE (change.organisation_id, change.recipient_id, change.membership_joined_at) = ($1, member.account_id, member.joined_at) AND change.permission = $2
        ORDER BY change.event_id DESC LIMIT 1
      ) AS latest ON true
      WHERE member.permission_role <> 'owner'
      ORDER BY member.display_name, member.account_id
    `, [scope.organisationId, permission])
    return rows
  })
}

export function listCompanyBankViewChanges(pool: Pool, scope: OrganisationScope, before: string | null) {
  return withOrganisationRead(pool, scope, async client => {
    const pageSize = 25
    const { rows } = await client.query<BankAccessChange>(`
      SELECT event_id::text AS id, recipient_name AS recipient, actor_name AS actor, permission, allowed,
        recorded_at AS at, request_id AS "requestId"
      FROM crossclause.company_bank_view_change
      WHERE organisation_id = $1 AND ($2::bigint IS NULL OR event_id < $2::bigint)
      ORDER BY event_id DESC LIMIT $3
    `, [scope.organisationId, before, pageSize + 1])
    return { events: rows.slice(0, pageSize), earlier: rows.length > pageSize ? rows[pageSize - 1].id : null }
  })
}
