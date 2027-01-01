// SPDX-License-Identifier: AGPL-3.0-only
import { isClauseId, readClauseNoteSelection, type ClauseId, type OrderedDraft } from "./contract.ts"
import { validClauseNoteRange, type ClauseNoteRange } from "./clause-notes.ts"

export type ChatRange = ClauseNoteRange & { clause: ClauseId }
export const quoteLimit = 8

export function rangeKey({ clause, from, to }: ChatRange) {
  return [clause, from, to].join(":")
}

export function validChatRanges(ranges: ChatRange[]) {
  if (!Array.isArray(ranges) || !ranges.length || ranges.length > quoteLimit) return false
  const seen = new Set<string>()
  for (const range of ranges) {
    if (!range || typeof range !== "object" || Array.isArray(range) || Object.keys(range).length !== 3 ||
        !Object.hasOwn(range, "clause") || !Object.hasOwn(range, "from") || !Object.hasOwn(range, "to") ||
        !isClauseId(range.clause) || !validClauseNoteRange(range) || seen.has(rangeKey(range))) return false
    seen.add(rangeKey(range))
  }
  return true
}

export function savedQuote(draft: OrderedDraft, { clause, from, to }: ChatRange) {
  const text = readClauseNoteSelection(draft, clause, { from, to })?.quote
  // ProseMirror positions count UTF-16 code units. A forged range can split an emoji.
  return text && !/[\ud800-\udfff]/u.test(text) ? text : undefined
}
