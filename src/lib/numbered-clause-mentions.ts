// SPDX-License-Identifier: AGPL-3.0-only
import { clauseOutline } from "./clause-hierarchy.ts"
import { contractParagraphs, type ClauseId, type OrderedDraft } from "./contract.ts"

const mention = /(?<![\p{L}\p{N}_])clause[\p{Zs}\t]+([1-9][0-9]*)(?![\p{L}\p{N}_])/giu
const continuation = /^(?:[./]\d|\s*\([a-z0-9]+\)|\s*[-–—]\s*\d|\s+(?:to|through|and)\s+(?:clause\s+)?\d)/iu

export function numberedClauseMentions(draft: OrderedDraft, source: ClauseId) {
  const body = draft.clauses[source]
  if (!body) return []
  const destinations = new Set<ClauseId>()
  const topLevel = new Map([...clauseOutline(draft).values()].filter(entry => entry.depth === 0).map(entry => [entry.number, entry.id]))
  for (const paragraph of contractParagraphs(body)) {
    const wording = (paragraph.content ?? []).map(node => node.type === "text" ? node.text ?? "" : "\uFFFC").join("")
    for (const match of wording.matchAll(mention)) {
      const target = topLevel.get(Number(match[1]))
      if (target && target !== source && !continuation.test(wording.slice(match.index + match[0].length))) {
        destinations.add(target)
      }
    }
  }
  return [...destinations]
}
