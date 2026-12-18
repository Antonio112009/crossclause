// SPDX-License-Identifier: AGPL-3.0-only
export const companyProfileFields = [
  { name: "legalName", label: "Legal name", limit: 200 },
  { name: "tradingName", label: "Trading name", limit: 200 },
  { name: "registrationCountry", label: "Country of registration", limit: 100 },
  { name: "registrationNumber", label: "Company registration number", limit: 80 },
  { name: "taxIdentifier", label: "Other tax identifier", limit: 80 },
  { name: "vatNumber", label: "VAT registration number", limit: 80 },
  { name: "registeredAddress", label: "Registered address", limit: 800, multiline: true },
  { name: "paymentTerms", label: "Standard payment terms", limit: 800, multiline: true },
] as const

type FieldName = (typeof companyProfileFields)[number]["name"]
export type CompanyProfileDetails = Record<FieldName, string>

export function companyProfileComplete(details: CompanyProfileDetails) {
  return Boolean(details.legalName && details.registrationCountry && details.registeredAddress)
}

const ukCompanyCountries = new Set([
  "uk", "gb", "gbr", "unitedkingdom", "greatbritain", "unitedkingdomofgreatbritainandnorthernireland",
  "england", "scotland", "wales", "northernireland",
  "великобритания", "соединённоекоролевство", "соединенноекоролевство",
  "англия", "шотландия", "уэльс", "севернаяирландия",
])

export function isUkCompanyCountry(country: string) {
  return ukCompanyCountries.has(country.toLowerCase().replace(/[.\s]+/g, ""))
}

export function normaliseCompanyVat(country: string, value: string) {
  const vat = value.trim()
  if (vat.length > 80 || /[\p{Cc}\p{Zl}\p{Zp}]/u.test(vat)) return null
  if (!vat || !isUkCompanyCountry(country)) return vat
  const compact = vat.replace(/\p{Zs}+/gu, "").toUpperCase()
  return /^(?:(?:GB|XI)?[0-9]{9}|GD[0-9]{3})$/.test(compact) ? compact : null
}

export function readCompanyProfileForm(form: FormData) {
  const details = {} as CompanyProfileDetails
  for (const field of companyProfileFields) {
    const { name, limit } = field
    const raw = form.get(name) ?? (name === "paymentTerms" || name === "vatNumber" ? "" : null)
    if (typeof raw !== "string" || raw.includes("\0")) return null
    const value = raw.replace(/\r\n?/g, "\n").trim()
    if (value.length > limit || (!("multiline" in field) && value.includes("\n"))) return null
    details[name] = value
  }
  return companyProfileFields.some(({ name }) => details[name]) ? details : null
}
