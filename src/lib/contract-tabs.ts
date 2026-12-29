// SPDX-License-Identifier: AGPL-3.0-only
import { contractContinuation, contractLink, contractRevisionNumber } from "./contract-links.ts"

export const contractTabLimit = 12

export type ContractTab = { href: string; title: string; projectName: string; revision: number | null }
export type ContractTabScope = { organisationId: string; storageKey: string; current: ContractTab }
/** A new tab has no contract until the reader chooses one. */
export type ContractTabStrip = Omit<ContractTabScope, "current"> & { current?: ContractTab }

export function contractTabStorageKey(actorId: string, organisationId: string) {
  return `crossclause:tabs:${actorId}:${organisationId.toLowerCase()}`
}

export function readContractTab(value: unknown, organisationId: string) {
  const validated = contractContinuation(value)
  if (!validated) return null
  const [path, query] = validated.split("?")
  const [, , organisation, , projectId, , contractId] = path.split("/")
  if (organisation.toLowerCase() !== organisationId.toLowerCase()) return null
  const revision = contractRevisionNumber(new URLSearchParams(query).get("revision"))
  const base = `/workspace/${organisationId}/projects/${projectId.toLowerCase()}/contracts/${contractId.toLowerCase()}`
  const href = contractLink(base, { revision: revision ?? undefined })
  return { href, projectId, contractId, revision }
}

export function newContractTabHref(projectHref: string) {
  return projectHref + "/open"
}

export function contractComparisonHref(organisationId: string, left: string, right: string) {
  return `/workspace/${organisationId}/compare?${new URLSearchParams({ left, right })}`
}
