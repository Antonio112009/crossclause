// SPDX-License-Identifier: AGPL-3.0-only
import type { ClauseId } from "./contract.ts"

export type PageHeading = { clause: ClauseId; title: string }
export type PageDestination = { title: string; page: number }
export type DraftPageMap = { byClause: Map<ClauseId, number>; byPage: ClauseId[] }

function headingKey(title: string) {
  return title.normalize("NFC").replace(/\s+/gu, " ").trim()
}

export function mapDraftPages(headings: PageHeading[], destinations: PageDestination[], count: number): DraftPageMap | null {
  if (!headings.length || !Number.isInteger(count) || count < 1) return null
  const byTitle = Map.groupBy(destinations, entry => headingKey(entry.title))
  const byClause = new Map<ClauseId, number>()
  const firstOnPage = new Map<number, ClauseId>()
  let previousPage = 1

  for (const { clause, title } of headings) {
    const matches = byTitle.get(headingKey(title))
    if (matches?.length !== 1) return null
    const { page } = matches[0]
    if (!Number.isInteger(page) || page < previousPage || page > count || byClause.has(clause)) return null
    byClause.set(clause, page)
    if (!firstOnPage.has(page)) firstOnPage.set(page, clause)
    previousPage = page
  }

  let previousClause = headings[0].clause
  const byPage = Array.from({ length: count }, (_page, index) => {
    previousClause = firstOnPage.get(index + 1) ?? previousClause
    return previousClause
  })
  return { byClause, byPage }
}
