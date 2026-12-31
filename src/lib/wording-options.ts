// SPDX-License-Identifier: AGPL-3.0-only
import type { TrialFinding, TrialRequest, TrialResult } from "./wording-trial.ts"

export const optionIds = "ABC"
export const optionLimit = optionIds.length
export const compactWording = (text: string) => text.trim().replace(/\s+/gu, " ")
export type Protection = "stronger" | "weaker" | "mixed" | "unchanged" | "uncertain"
export type OptionRequest = Omit<TrialRequest, "replacement"> & { alternatives: string[] }
export type PartyAssessment = { level: Protection; reason: string }
export type OptionAssessment = {
  original: string
  alternative: string
  supplier: PartyAssessment
  customer: PartyAssessment
  findings: TrialFinding[]
}
export type OptionResult = Exclude<TrialResult, { status: "analysed" }>
  | { status: "analysed"; pence: number; model: string; options: OptionAssessment[] }
