// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool, PoolClient } from "pg"
import { companyProfileFields, normaliseCompanyVat, type CompanyProfileDetails } from "../lib/company-profile.ts"
import { readTextVariableValue } from "../lib/text-variables.ts"
import type { ContractScope } from "./contracts.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite, type OrganisationScope } from "./organisations.ts"

type CompanyProfile = CompanyProfileDetails & {
  version: number
  createdBy: string
  createdAt: Date
}

const profileColumns = `
  version, created_by AS "createdBy", created_at AS "createdAt",
  legal_name AS "legalName", trading_name AS "tradingName", registration_country AS "registrationCountry",
  registration_number AS "registrationNumber", tax_identifier AS "taxIdentifier", registered_address AS "registeredAddress",
  payment_terms AS "paymentTerms", vat_number AS "vatNumber"
`

export function readCompanyProfile(pool: Pool, scope: OrganisationScope, version: number | null = null) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<CompanyProfile>(`
      SELECT ${profileColumns} FROM crossclause.company_profile_version
      WHERE organisation_id = $1 AND ($2::integer IS NULL OR version = $2)
      ORDER BY version DESC LIMIT 1
    `, [scope.organisationId, version])
    return rows[0] ?? null
  })
}

const completeProfile = "legal_name <> '' AND registration_country <> '' AND registered_address <> ''"

export type CompanyProfileOption = { version: number; legalName: string }

export function listCompleteCompanyProfiles(pool: Pool, scope: OrganisationScope) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<CompanyProfileOption>(`
      SELECT version, legal_name AS "legalName" FROM crossclause.company_profile_version
      WHERE organisation_id = $1 AND ${completeProfile}
      ORDER BY version DESC
    `, [scope.organisationId])
    return rows
  })
}

export async function canSelectCompanyProfile(client: PoolClient, scope: OrganisationScope, version: number | null) {
  const { rowCount } = await client.query(`
    SELECT FROM crossclause.membership
    WHERE organisation_id = $1 AND account_id = $2 AND permission_role = 'owner' AND revoked_at IS NULL
      AND ($3::integer IS NULL OR EXISTS (
        SELECT FROM crossclause.company_profile_version
        WHERE organisation_id = $1 AND version = $3 AND ${completeProfile}
      ))
  `, [scope.organisationId, scope.actorId, version])
  return rowCount === 1
}

const companyNameFields = ["legalName", "tradingName"] as const
const companyRegistrationFields = [...companyNameFields, "registrationCountry", "registrationNumber", "vatNumber"] as const
const companyVariableFields = {
  names: companyNameFields,
  registration: companyRegistrationFields,
  details: [...companyRegistrationFields, "registeredAddress"],
  payment: ["paymentTerms"],
} as const
type CompanyVariableField = (typeof companyVariableFields)[keyof typeof companyVariableFields][number]
export type CompanyVariableOption = { field: CompanyVariableField; value: string; version: number }

export function listInsertableCompanyDetails(pool: Pool, scope: ContractScope, selection: keyof typeof companyVariableFields = "names") {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<Record<CompanyVariableOption["field"], string | null> & { version: number | null }>(`
      SELECT profile.version, profile.legal_name AS "legalName", profile.trading_name AS "tradingName",
        profile.registration_country AS "registrationCountry", profile.registration_number AS "registrationNumber",
        profile.vat_number AS "vatNumber", CASE WHEN $5 = 'details' THEN profile.registered_address END AS "registeredAddress",
        CASE WHEN $5 = 'payment' THEN profile.payment_terms END AS "paymentTerms"
      FROM crossclause.contract AS contract
      JOIN crossclause.contract_revision AS revision USING (organisation_id, project_id, contract_id)
      JOIN crossclause.membership AS owner ON owner.organisation_id = contract.organisation_id
      LEFT JOIN LATERAL (
        SELECT version, legal_name, trading_name, registration_country, registration_number, vat_number, registered_address, payment_terms
        FROM crossclause.company_profile_version
        WHERE organisation_id = contract.organisation_id
          AND (revision.company_profile_version IS NULL OR version = revision.company_profile_version)
        ORDER BY version DESC LIMIT 1
      ) AS profile ON true
      WHERE (contract.organisation_id, contract.project_id, contract.contract_id) = ($1, $2, $3)
        AND revision.revision = contract.head_revision
        AND owner.account_id = $4 AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL
        AND crossclause.can_edit_project($1, $2)
    `, [scope.organisationId, scope.projectId, scope.contractId, scope.actorId, selection])
    const profile = rows[0]
    if (!profile) return null
    const { version } = profile
    if (version === null) return []
    return companyVariableFields[selection].flatMap<CompanyVariableOption>(field => {
      const raw = profile[field]
      const singleLine = field === "registeredAddress" || field === "paymentTerms"
      const value = readTextVariableValue(singleLine ? raw?.replace(/\s+/gu, " ") : raw)
      return value ? [{ field, value, version }] : []
    })
  })
}

export async function saveCompanyProfile(pool: Pool, scope: OrganisationScope, input: {
  base: number
  requestId: string
  details: Omit<CompanyProfileDetails, "paymentTerms" | "vatNumber"> & Partial<Pick<CompanyProfileDetails, "paymentTerms" | "vatNumber">>
}): Promise<"saved" | "conflict" | "unavailable" | "invalidVat"> {
  const { base, requestId } = input
  if (!validUuid(requestId) || !Number.isInteger(base) || base < 0 || base >= 2_147_483_647) return "unavailable"
  const { organisationId, actorId } = scope
  return withOrganisationWrite(pool, scope, async client => {
    const owner = await client.query(`
      SELECT FROM crossclause.membership
      WHERE organisation_id = $1 AND account_id = $2 AND permission_role = 'owner' AND revoked_at IS NULL
    `, [organisationId, actorId])
    if (!owner.rowCount) return "unavailable"
    const vatNumber = normaliseCompanyVat(input.details.registrationCountry, input.details.vatNumber ?? "")
    if (vatNumber === null) return "invalidVat"
    const details = { ...input.details, paymentTerms: input.details.paymentTerms ?? "", vatNumber }

    const result = await client.query(`
      INSERT INTO crossclause.company_profile_version
        (organisation_id, version, request_id, created_by, legal_name, trading_name, registration_country,
          registration_number, tax_identifier, registered_address, payment_terms, vat_number)
      SELECT $1::uuid, $2::integer + 1, $3::uuid, $4::uuid, $5, $6, $7, $8, $9, $10, $11, $12
      WHERE $2 = COALESCE((
        SELECT max(version) FROM crossclause.company_profile_version WHERE organisation_id = $1
      ), 0)
      ON CONFLICT DO NOTHING
    `, [organisationId, base, requestId, actorId, details.legalName, details.tradingName,
      details.registrationCountry, details.registrationNumber, details.taxIdentifier, details.registeredAddress,
      details.paymentTerms, details.vatNumber])
    if (result.rowCount === 1) return "saved"

    const previous = await client.query<CompanyProfile>(`
      SELECT ${profileColumns} FROM crossclause.company_profile_version
      WHERE organisation_id = $1 AND request_id = $2 AND version = $3 AND created_by = $4
    `, [organisationId, requestId, base + 1, actorId])
    const original = previous.rows[0]
    return original && companyProfileFields.every(({ name }) => original[name] === details[name]) ? "saved" : "conflict"
  })
}
