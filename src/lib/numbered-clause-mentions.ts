// SPDX-License-Identifier: AGPL-3.0-only
import { clauseOutline } from "./clause-hierarchy.ts"
import { contractParagraphs, type ClauseId, type OrderedDraft } from "./contract.ts"

const mention = /(?<![\p{L}\p{N}_])clause[\p{Zs}\t]+([1-9][0-9]*(?:\.[0-9]+)*)(?![\p{L}\p{N}_])/giu
const range = /^(?:\s*\(\s*[a-z0-9]+\s*\))?(?:\s*[-\u2010-\u2015−/]\s*|\s+(?:to|through)\s+)(?:clauses?\s+)?\d+(?:\.\d+)*/iu
const suffix = /^(?:\s*\.+\s*\d|[./][\p{L}\p{N}]|\s*\(\s*[a-z0-9]+\s*\))/iu
const shorthand = /^(?:\s*[,&]\s*|\s+(?:and|or)\s+)\d/iu
const otherDocument = /^\s+(?:of\s+(?!this\s+(?:agreement|contract)\b(?![’']s\b))|in\s+(?:(?:the|this|that|another|an?)\s+)?(?:schedule|annex|appendix|agreement|contract|act)\b)/iu

export function numberedClauseMentions(draft: OrderedDraft, source: ClauseId) {
  const body = draft.clauses[source]
  if (!body) return []
  const destinations = new Set<ClauseId>()
  const byNumber = new Map([...clauseOutline(draft).values()].map(({ number, id }) => [String(number), id]))
  for (const paragraph of contractParagraphs(body)) {
    const wording = (paragraph.content ?? []).map(node => node.type === "text" ? node.text ?? "" : "\uFFFC").join("")
    let rangeEnd = 0
    for (const match of wording.matchAll(mention)) {
      const afterNumber = match.index + match[0].length
      const following = wording.slice(afterNumber)
      const endpoint = range.exec(following)
      if (endpoint) {
        rangeEnd = afterNumber + endpoint[0].length
        continue
      }
      if (match.index < rangeEnd || suffix.test(following) || shorthand.test(following) || otherDocument.test(following)) continue
      const target = byNumber.get(match[1])
      if (target && target !== source) destinations.add(target)
    }
  }
  return [...destinations]
}
