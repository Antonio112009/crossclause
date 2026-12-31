// SPDX-License-Identifier: AGPL-3.0-only
import type { ClauseId, ReferenceRelationship } from "./contract.ts"

export type ProposalRoot = { projectId: string; contractId: string; clause: ClauseId; revision: number }
export type ProposalLocation = ProposalRoot & {
  title: string; contract: string; number: string; href: string; text: string
}
export type ProposalPath = { from: number; to: number; types: ReferenceRelationship[]; semantic?: { id: string; changed: boolean } }
export type ProposalImpactResult =
  | { status: "ready"; locations: ProposalLocation[]; links: ProposalPath[]; limited: boolean }
  | { status: "unavailable" | "stale" | "invalid" }

export function proposalKey(row: ProposalRoot) {
  return [row.projectId.toLowerCase(), row.contractId.toLowerCase(), row.clause, row.revision].join("/")
}

// The displayed clause can include expanded references that occupy a single
// editor position. Use context only when every visible quote is unambiguous.
export function contextualEdits(text: string, edits: readonly { original: string; replacement: string }[], fullText = false) {
  if (!fullText && text.endsWith("…")) return null
  const sorted = edits.map(({ original, replacement }, index) => ({
    original, replacement, index, start: text.indexOf(original),
  })).sort((a, b) => a.start - b.start)
  let cursor = 0
  const parts = []
  for (const { original, replacement, start, index } of sorted) {
    if (!original || start < cursor || start !== text.lastIndexOf(original)) return null
    parts.push({ before: text.slice(cursor, start), original, replacement, index })
    cursor = start + original.length
  }
  return { parts, tail: text.slice(cursor) }
}

// Start with every changed clause at distance zero. Even if two edits are
// connected, neither is an unchanged dependant of the other.
export function proposalRoutes(roots: ProposalRoot[], result: Extract<ProposalImpactResult, { status: "ready" }>) {
  const ids = new Map(result.locations.map((row, i) => [proposalKey(row), i]))
  const paths = new Map<number, ProposalPath[]>()
  for (const root of roots) {
    const id = ids.get(proposalKey(root))
    if (id === undefined) return null
    paths.set(id, [])
  }
  const changed = new Set(paths.keys())
  const incoming = Map.groupBy(result.links, edge => edge.to)
  const within = result.links.filter(({ from, to }) => from !== to && changed.has(from) && changed.has(to))
  const checks: { row: ProposalLocation; path: ProposalPath[] }[] = []
  for (const [id, tail] of paths) {
    for (const edge of incoming.get(id) ?? []) {
      if (paths.has(edge.from)) continue
      const path = [edge, ...tail]
      paths.set(edge.from, path)
      checks.push({ row: result.locations[edge.from], path })
    }
  }
  return { changed: [...changed].map(i => result.locations[i]), checks, within }
}
