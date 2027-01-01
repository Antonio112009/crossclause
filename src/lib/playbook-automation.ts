// SPDX-License-Identifier: AGPL-3.0-only
import type { PlanCall } from "./chat-review-plan.ts"
import type { EnforcementFailure, PlaybookWatch } from "./playbook-enforcement.ts"
import type { PlaybookRef } from "./playbook-intelligence.ts"

export const automationRuns = [1, 5, 10, 25, 50] as const
export type AutomationTarget = { projectId: string; playbook: PlaybookRef }
export type AutomationSettings = AutomationTarget & {
  action: "preview"
  sample: { projectId: string; contractId: string; revision: number }
  version: number
  locale: "en-GB" | "ru"
  runs: number
  runPence: number
}
export type AutomationCommand = AutomationSettings | { action: "list"; playbook: PlaybookRef }
  | (AutomationTarget & { action: "enable"; ticket: string })
  | (AutomationTarget & { action: "disable"; version: number })

export type AutomationProject = { projectId: string; name: string; runPence: number; monthlyPence: number }
export type AutomationRule = AutomationTarget & {
  enabled: boolean
  version: number
  runs: number
  remaining: number
  runPence: number
  spentPence: number
  state: PlaybookWatch["state"] | "empty"
  queued: number
  last: { contractId: string; title: string; revision: number } | null
}
export type AutomationList = { status: "ok"; projects: AutomationProject[]; rules: AutomationRule[] }
export type AutomationPreview = { status: "preview"; quote: PlanCall; ticket: string; expires: number }
export type AutomationResult = AutomationList | AutomationPreview | EnforcementFailure
