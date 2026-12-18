// SPDX-License-Identifier: AGPL-3.0-only
export const noteReasons = {
  note: "Note",
  unresolved: "Unresolved",
  investigate: "Investigate",
  client: "Check with client",
  partner: "Discuss with partner",
  legal: "Seek legal review",
} as const

export type NoteReason = keyof typeof noteReasons
export const noteLength = 10000
export const noteSelectionLimit = 500
export type ClauseNoteRange = { from: number; to: number }
export type ClauseNoteSelection = ClauseNoteRange & { quote: string }

export function validClauseNoteRange(range: ClauseNoteRange) {
  return Number.isInteger(range.from) && Number.isInteger(range.to) && range.from >= 1 && range.to <= 1_000_000 &&
    range.to > range.from && range.to - range.from <= noteSelectionLimit
}

export function validNoteReason(value: unknown): value is NoteReason {
  return typeof value === "string" && Object.hasOwn(noteReasons, value)
}

export function noteText(value: unknown) {
  if (typeof value !== "string") return null
  const text = value.trim()
  return text && text.length <= noteLength && !text.includes("\0") ? text : null
}

export const noteReactions = { useful: "Useful", acknowledged: "Acknowledged" } as const
export type NoteReaction = keyof typeof noteReactions

export function validNoteReaction(value: unknown): value is NoteReaction {
  return typeof value === "string" && Object.hasOwn(noteReactions, value)
}

export function discussionReplyAnchor(noteId: string, replyId: string) {
  return `reply-${noteId}-${replyId}`
}
