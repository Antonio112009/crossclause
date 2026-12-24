// SPDX-License-Identifier: AGPL-3.0-only
export const rationaleReasonLimit = 2000
export const rationaleSourceLimit = 5
export const rationaleReferenceLimit = 400
export const rationaleSourceNoteLimit = 400

export const rationaleOutcomes = ["change", "keep", "declined", "superseded"] as const
export type RationaleOutcome = typeof rationaleOutcomes[number]
export type RationaleSource = { reference: string; note: string }
export type RecentRationale = {
  missing: number | null
  entries: { id: string; revision: number; outcome: RationaleOutcome; reason: string; author: string; recordedAt: string; replaced: boolean }[]
}
export type RationaleResult = "saved" | "invalid" | "conflict" | "unavailable"

export function isRationaleOutcome(value: unknown): value is RationaleOutcome {
  return typeof value === "string" && rationaleOutcomes.some(outcome => outcome === value)
}

export function normaliseRationaleText(value: unknown, limit: number) {
  if (typeof value !== "string") return null
  const text = value.trim().replace(/\r\n?/g, "\n")
  return text.length <= limit && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(text) ? text : null
}

export function readRationaleSources(values: { reference: unknown; note: unknown }[]) {
  if (values.length > rationaleSourceLimit) return null
  const sources: RationaleSource[] = []
  for (const source of values) {
    const reference = normaliseRationaleText(source.reference, rationaleReferenceLimit)
    const note = normaliseRationaleText(source.note, rationaleSourceNoteLimit)
    if (reference === null || note === null || (!reference && note)) return null
    if (reference) sources.push({ reference, note })
  }
  return sources
}
