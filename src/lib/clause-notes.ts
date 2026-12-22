// SPDX-License-Identifier: AGPL-3.0-only
export const noteReasons = ["note", "unresolved", "investigate", "client", "partner", "legal"] as const

export type NoteReason = typeof noteReasons[number]
export const noteLength = 10000
export const noteSelectionLimit = 500
export type ClauseNoteRange = { from: number; to: number }
export type ClauseNoteSelection = ClauseNoteRange & { quote: string }

export function validClauseNoteRange(range: ClauseNoteRange) {
  return Number.isInteger(range.from) && Number.isInteger(range.to) && range.from >= 1 && range.to <= 1_000_000 &&
    range.to > range.from && range.to - range.from <= noteSelectionLimit
}

export function validNoteReason(value: unknown): value is NoteReason {
  return noteReasons.some(reason => reason === value)
}

export function noteText(value: unknown) {
  if (typeof value !== "string") return null
  const text = value.trim()
  return text && text.length <= noteLength && !text.includes("\0") ? text : null
}

export const noteReactions = ["useful", "acknowledged"] as const
export type NoteReaction = typeof noteReactions[number]

export function validNoteReaction(value: unknown): value is NoteReaction {
  return noteReactions.some(reaction => reaction === value)
}

export function discussionReplyAnchor(noteId: string, replyId: string) {
  return `reply-${noteId}-${replyId}`
}
