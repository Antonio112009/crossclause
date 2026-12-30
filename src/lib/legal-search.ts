// SPDX-License-Identifier: AGPL-3.0-only

export const legalSearchSites = {
  legislation: { address: "https://www.legislation.gov.uk/all", parameter: "title" },
  judgment: { address: "https://caselaw.nationalarchives.gov.uk/search", parameter: "query" },
} as const

export function legalSearchUrl(kind: keyof typeof legalSearchSites, query: string, online: boolean) {
  if (!online || !query.trim()) return null
  const { address, parameter } = legalSearchSites[kind]
  const url = new URL(address)
  url.searchParams.set(parameter, query.trim())
  return url.href
}
