// SPDX-License-Identifier: AGPL-3.0-only
import { isClauseId, readClauseNoteSelection, type ClauseId, type OrderedDraft } from "./contract.ts"
import { validClauseNoteRange, type ClauseNoteRange } from "./clause-notes.ts"
import { clauseOutline } from "./clause-hierarchy.ts"
import type { ChatPassage } from "./document-conversation.ts"

export type ChatRange = ClauseNoteRange & { clause: ClauseId }
export const quoteLimit = 8

export function rangeKey({ clause, from, to }: ChatRange) {
  return [clause, from, to].join(":")
}

export function validChatRanges(ranges: unknown): ranges is ChatRange[] {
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

// Resolve the complete set once from the authorised snapshot. Only the printed
// numbers and wording can enter a model request. Keep even deeply nested
// citation labels within the message size limit without changing their targets.
export function resolveChatQuotes(draft: OrderedDraft, revision: number, ranges: ChatRange[]) {
  const outline = clauseOutline(draft)
  const quotes: { clause: string; text: string }[] = []
  const passages: ChatPassage[] = []
  for (const range of ranges) {
    const { clause, from, to } = range
    const number = outline.get(clause)?.number
    const text = savedQuote(draft, range)
    if (!number || !text) return null
    const printed = String(number)
    const label = printed.length > 120 ? printed.slice(0, 60) + "…" + printed.slice(-60) : printed
    quotes.push({ clause: printed, text })
    passages.push({ clause, revision, label: "§ " + label, range: { from, to } })
  }
  return { quotes, passages }
}
