// SPDX-License-Identifier: AGPL-3.0-only
import { readFileSync } from "node:fs"
import { companyProfileFields, type CompanyProfileDetails } from "../lib/company-profile.ts"

type RegistryField = "legalName" | "registrationNumber" | "registeredAddress"
export type CompaniesHouseMatch = {
  fields: Partial<Pick<CompanyProfileDetails, RegistryField>>
  status: string | null
}
type CompaniesHouseError = "unverified" | "profileUnavailable" | "disabled" | "invalidNumber" | "notFound" | "registryUnavailable"
export type CompaniesHouseLookup = { match: CompaniesHouseMatch | null; error?: CompaniesHouseError }

const registry = "https://api.company-information.service.gov.uk"

export function companiesHouseKey() {
  const configured = process.env.CROSSCLAUSE_COMPANIES_HOUSE_API_KEY?.trim()
  if (configured) return configured
  try {
    return readFileSync("/run/secrets/CROSSCLAUSE_COMPANIES_HOUSE_API_KEY", "utf8").trim() || null
  } catch {
    return null
  }
}

function companyNumber(value: unknown) {
  if (typeof value !== "string") return null
  const number = value.trim().toUpperCase()
  return /^[A-Z0-9]{8}$/.test(number) ? number : null
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

function singleLine(value: unknown, limit: number) {
  if (typeof value !== "string") return null
  const text = value.trim()
  return text && text.length <= limit && !/[\u0000-\u001f\u007f]/u.test(text) ? text : null
}

function address(value: unknown) {
  const item = record(value)
  const premises = singleLine(item.premises, 200)
  const street = singleLine(item.address_line_1, 200)
  const firstLine = premises && (street === premises || street?.startsWith(premises + " "))
    ? street : [premises, street].filter(Boolean).join(" ")
  const box = singleLine(item.po_box, 200)
  const country = singleLine(item.country, 200)
  const lines = [singleLine(item.care_of, 200), firstLine, singleLine(item.address_line_2, 200),
    box && (/^PO BOX /i.test(box) ? box : "PO Box " + box), singleLine(item.locality, 200), singleLine(item.region, 200),
    singleLine(item.postal_code, 200), country === "Not specified" ? null : country].filter(Boolean)
  const result = [...new Set(lines)].join("\n")
  const limit = companyProfileFields.find(field => field.name === "registeredAddress")!.limit
  return result && result.length <= limit ? result : null
}

export async function lookupCompaniesHouseProfile(value: unknown, key: string, fetchProfile = fetch): Promise<CompaniesHouseLookup> {
  const number = companyNumber(value)
  if (!number) return { match: null, error: "invalidNumber" }
  try {
    const response = await fetchProfile(registry + "/company/" + number, {
      headers: { authorization: "Basic " + Buffer.from(key + ":", "utf8").toString("base64"), accept: "application/json" },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(5000),
    })
    if (response.status === 404) return { match: null, error: "notFound" }
    if (!response.ok) return { match: null, error: "registryUnavailable" }
    const profile = record(await response.json())
    const nameLimit = companyProfileFields.find(field => field.name === "legalName")!.limit
    const legalName = singleLine(profile.company_name, nameLimit)
    if (!legalName || companyNumber(profile.company_number) !== number) return { match: null, error: "registryUnavailable" }
    const registeredAddress = address(profile.registered_office_address)
    const status = singleLine(profile.company_status, 60)?.replaceAll("-", " ") ?? null
    return { match: { fields: { legalName, registrationNumber: number, ...(registeredAddress ? { registeredAddress } : {}) }, status } }
  } catch {
    return { match: null, error: "registryUnavailable" }
  }
}
