// SPDX-License-Identifier: AGPL-3.0-only
import { basicChecks, type PlanPreview, type PlanTarget, type ReviewPlanRequest } from "./chat-review-plan.ts"

export type ScheduleSettings = {
  quietMinutes: 0 | 1 | 5 | 15 | 60
  frequency: "none" | "daily" | "weekly"
  time: string // HH:mm UTC
  weekday: number // ISO weekday 1 (Monday) to 7
  permission: "always" | "above" | "automatic"
  thresholdPence: number
  runPence: number
  monthlyPence: number
}

export type ScheduleReason = "permission" | "threshold" | "budget" | "changed" | "unavailable"
export type ScheduleTrigger = "edit" | "timer" | "both"
export type ScheduleSummary = PlanTarget & {
  id: string
  version: number
  contract: string
  project: string
  session: string
  revision: number
  settings: ScheduleSettings | null
  request: ReviewPlanRequest | null
  enabled: boolean
  nextRun: string | null
  editDue: string | null
  spentPence: number
  heldPence: number
  lastJob: string | null
  lastTrigger: ScheduleTrigger | null
  lastAt: string | null
  outcome: "queued" | "pending" | "skipped" | "disabled" | "blocked" | null
  pending: null | { id: string; revision: number; reason: ScheduleReason; maxPence: number | null }
}
export type ScheduleResult = { status: "saved" | "skipped" | "disabled" | "queued"; id: string }
  | { status: "invalid" | "changed" | "denied" | "budget" | "busy" | "unavailable" | "expired" }

export type SchedulePreview = { status: "preview"; request: ReviewPlanRequest; quote: PlanPreview }
  | Exclude<ScheduleResult, { id: string }>

export const scheduleEligible = (request: ReviewPlanRequest) => !request.after &&
  request.steps.every(kind => basicChecks.some(check => kind === check))
