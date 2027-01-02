// SPDX-License-Identifier: AGPL-3.0-only
import type { ExperienceOutcome, ExperienceRule } from "./company-experience.ts"
import type { LoadChatRecords } from "./chat-activity.ts"

export type RuleSummary = Pick<ExperienceRule, "id" | "version" | "scope" | "topic"> & { title: string | null }
export type RuleDetail = RuleSummary & {
  safeguards: ExperienceRule["safeguards"]
  custom?: { event: string; questions: string[] }
}
export type RuleResult = { organisation: string; revision: number } & (
  { rules: RuleSummary[] } | { rule: RuleDetail; outcome: ExperienceOutcome | null }
)
export type LoadRules = LoadChatRecords<RuleResult>
