// SPDX-License-Identifier: AGPL-3.0-only
import type { PlanCall } from "./chat-review-plan.ts"
import type { EnforcementFailure } from "./playbook-enforcement.ts"
import type { PlaybookRef } from "./playbook-intelligence.ts"

export const playbookBatchLimit = 10
export type PlaybookBatchItem = { projectId: string; contractId: string; revision: number }
export type PlaybookBatchRequest = {
  playbook: PlaybookRef
  items: PlaybookBatchItem[]
  locale: "ru" | "en-GB"
  approval?: string
}
export type PlaybookBatchIssue = EnforcementFailure["status"]
export type PlaybookBatchOutcome = { status: "assessed" | "skipped" | PlaybookBatchIssue; pence?: number }
type Limits = {
  maxPence: number
  runPence: number
  monthlyPence: number
  availablePence?: number // Only owners may see the organisation's remaining balance.
}
// Quotes and outcomes correspond to request.items in their original order.
export type PlaybookBatchResult =
  | ({ status: "quoted"; quotes: PlanCall[]; approval: string; expires: string } & Limits)
  | { status: "finished"; outcomes: PlaybookBatchOutcome[] }
  | ({ status: "blocked"; reason: PlaybookBatchIssue; index?: number } & Partial<Limits>)
