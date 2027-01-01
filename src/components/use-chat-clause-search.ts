// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useMemo } from "react"
import { clauseOutline } from "@/lib/clause-hierarchy"
import { excerpt, targetTitle, type OrderedDraft } from "@/lib/contract"
import { useTargetLabel } from "./use-target-label"

export function clauseSnippet(text: string, words: string[]) {
  const lower = text.toLowerCase()
  const word = words.find(part => lower.includes(part))
  // Keep qualifiers before a late match when the excerpt still has room.
  const start = word ? Math.max(0, Math.min(lower.indexOf(word) - 20, text.length - 140)) : 0
  const end = start + 140
  return (start ? "…" : "") + text.slice(start, end) + (text.length > end ? "…" : "")
}

// The reference and comparison pickers search the same saved wording. Neither
// may use the live editor document or infer a choice from the cursor.
export function useChatClauseSearch(query: string, latest: OrderedDraft, choice?: { draft?: OrderedDraft }) {
  const label = useTargetLabel()
  const draft = choice ? choice.draft : latest
  const outline = useMemo(() => clauseOutline(draft ?? latest), [draft, latest])
  const rows = useMemo(() => draft ? draft.order.map(id => ({
    id, heading: targetTitle(id, draft.clauses), text: excerpt(draft.clauses[id], outline),
    number: String(outline.get(id)!.number),
  })) : [], [draft, outline])
  return { label, outline, rows, ...filterClauses(query, rows, row => label(row.id, outline)) }
}

export function filterClauses<Row extends { number: string; heading: string; text: string }>(
  query: string, rows: Row[], label?: (row: Row) => string,
) {
  const term = query.trim().toLowerCase().replace(/^§\s*/, "")
  const words = term.split(/\s+/)
  const matches = rows.filter(row => {
    const text = [row.number, label?.(row), row.heading, row.text].join(" ").toLowerCase()
    return words.every(word => text.includes(word))
  })
  // An amount or date in an earlier clause may contain the requested number.
  const numbered = matches.findIndex(item => item.number === term)
  if (numbered > 0) matches.unshift(...matches.splice(numbered, 1))
  return { words, matches }
}
