// SPDX-License-Identifier: AGPL-3.0-only
export const integrityDecisionOutcomes = {
  confirmed: "Confirmed",
  dismissed: "Dismissed",
  "risk-accepted": "Risk accepted",
  referred: "Referred for review",
  reopened: "Reopened",
} as const

export type IntegrityDecisionOutcome = keyof typeof integrityDecisionOutcomes

export function isIntegrityDecisionOutcome(value: unknown): value is IntegrityDecisionOutcome {
  return typeof value === "string" && Object.hasOwn(integrityDecisionOutcomes, value)
}

export type IntegrityDecision = {
  id: string; finding: string; outcome: IntegrityDecisionOutcome
  reason: string; author: string; recordedAt: Date
}
