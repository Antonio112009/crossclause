// SPDX-License-Identifier: AGPL-3.0-only
export const rationaleReasonLimit = 2000
export const rationaleSourceLimit = 5
export const rationaleReferenceLimit = 400
export const rationaleSourceNoteLimit = 400

export const rationaleOutcomes = ["change", "keep", "declined", "superseded"] as const
export type RationaleOutcome = typeof rationaleOutcomes[number]
export type RationaleSource = { reference: string; note: string }
export type RationaleResult = "saved" | "invalid" | "conflict" | "unavailable"

export function isRationaleOutcome(value: unknown): value is RationaleOutcome {
  return typeof value === "string" && rationaleOutcomes.some(outcome => outcome === value)
}
