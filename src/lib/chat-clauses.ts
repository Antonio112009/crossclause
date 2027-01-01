// SPDX-License-Identifier: AGPL-3.0-only
import { clauseOutline } from "./clause-hierarchy.ts"
import { excerpt, isClauseId, targetTitle, type ClauseId, type OrderedDraft } from "./contract.ts"
import type { ChatPassage } from "./document-conversation.ts"

export const chatClauseLimit = 8

export function validChatClauses(ids: unknown): ids is ClauseId[] {
  if (!Array.isArray(ids) || ids.length < 2 || ids.length > chatClauseLimit) return false
  const seen = new Set<ClauseId>()
  for (const id of ids) {
    if (!isClauseId(id) || seen.has(id)) return false
    seen.add(id)
  }
  return true
}

// Preserve selection order. Internal identifiers belong only to the source links.
export function resolveChatClauses(draft: OrderedDraft, revision: number, ids: ClauseId[]) {
  const outline = clauseOutline(draft)
  const wording: { clause: string; heading: string; text: string }[] = []
  const passages: ChatPassage[] = []
  for (const id of ids) {
    const entry = outline.get(id)
    if (!entry) return null
    const clause = String(entry.number)
    const heading = targetTitle(id, draft.clauses)
    wording.push({ clause, heading, text: excerpt(draft.clauses[id], outline) })
    // Keep eight citation labels within the JSONB limit, even with deep numbering.
    const label = Array.from(clause + ". " + heading)
    passages.push({ clause: id, revision, selection: true,
      label: label.length > 120 ? label.slice(0, 119).join("") + "…" : label.join("") })
  }
  return { wording, passages }
}
