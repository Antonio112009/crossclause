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
