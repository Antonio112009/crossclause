// SPDX-License-Identifier: AGPL-3.0-only
export const quickSearchLimit = 8
/** A new tab lists contracts to choose from, so it holds more than a search does. */
export const contractListLimit = 50
export const quickSearchQueryLimit = 200

export type QuickSearchResults = {
  projects: { id: string; name: string }[]
  contracts: { id: string; projectId: string; title: string; project: string }[]
}

export function quickSearchTerms(query: string) {
  return query.toLowerCase().trim().split(/\s+/).filter(Boolean)
}
