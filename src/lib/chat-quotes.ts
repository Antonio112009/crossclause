// SPDX-License-Identifier: AGPL-3.0-only
import { excerpt, isClauseId, readClauseNoteSelection, type ClauseId, type OrderedDraft } from "./contract.ts"
import { noteSelectionLimit, validClauseNoteRange, type ClauseNoteRange } from "./clause-notes.ts"
import { clauseOutline } from "./clause-hierarchy.ts"
import type { ChatPassage } from "./document-conversation.ts"

export type ChatRange = ClauseNoteRange & { clause: ClauseId }
export const quoteLimit = 8

const textSize = (text: string) => text.replace(/\s/g, "").length

// A larger body cannot fit in a single question. This bound lets a reused
// citation carry just enough information for the editor to check its scope.
export function wordingSize(draft: OrderedDraft) {
  const outline = clauseOutline(draft)
  const limit = quoteLimit * noteSelectionLimit
  let size = 0
  for (const id of draft.order) {
    size += textSize(excerpt(draft.clauses[id], outline))
    if (size > limit) return limit + 1
  }
  return size
}

// A validated range contains only plain text in a paragraph. Its positions
// therefore map exactly to UTF-16 offsets. Count only the new suffix of each
// overlapping range, without changing the order of the author's citations.
export function quotesCoverBody(size: number, items: (ChatRange & { text: string })[]) {
  const ends = new Map<ClauseId, number>()
  let covered = 0
  for (const { clause, from, to, text } of items.toSorted((a, b) => a.from - b.from)) {
    const end = ends.get(clause) ?? 0
    if (to <= end) continue
    covered += textSize(text.slice(Math.max(0, end - from)))
    ends.set(clause, to)
  }
  return size > 0 && covered === size
}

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
  const size = wordingSize(draft)
  const wholeSelection = quotesCoverBody(size, ranges.map((range, index) => ({ ...range, text: quotes[index].text })))
  return { quotes, passages, wordingSize: size, wholeSelection }
}
