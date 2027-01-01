// SPDX-License-Identifier: AGPL-3.0-only
import type { ExperienceOutcome, ExperienceRule } from "./company-experience.ts"

export type RuleChoice = { id: string; version: number }
export type RuleRequest = { conversation: string; revision: number } & (RuleChoice | { id?: never; version?: never })
export type RuleSummary = Pick<ExperienceRule, "id" | "version" | "scope" | "topic"> & { title: string | null }
export type RuleDetail = RuleSummary & {
  safeguards: ExperienceRule["safeguards"]
  custom?: { event: string; questions: string[] }
}
export type RuleResult = { organisation: string; revision: number } & (
  { rules: RuleSummary[] } | { rule: RuleDetail; outcome: ExperienceOutcome | null }
)
export type LoadRules = (input: RuleRequest, signal: AbortSignal) => Promise<RuleResult>

export function rulesBody({ conversation, revision, id, version }: RuleRequest) {
  return JSON.stringify({ action: "rules", conversation, revision, id, version })
}
