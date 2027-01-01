// SPDX-License-Identifier: AGPL-3.0-only
import type { AgentEdit } from "./agent-edits.ts"
import type { PlanCall } from "./chat-review-plan.ts"
import type { ConfirmedDraft } from "./draft-save.ts"
import type { Assessment, IntelligenceRequest, IntelligenceResult, PlaybookRef } from "./playbook-intelligence.ts"

export type AssessRequest = Extract<IntelligenceRequest, { action: "assess" }>
export type IntelligencePreview = Extract<IntelligenceResult, { status: "preview" }>
export type EnforcementFailure = {
  status: "invalid" | "denied" | "unavailable" | "uncertain" | "budget" | "size" | "retention" | "expired" |
    "duplicate" | "withheld" | "empty" | "invalidAnswer" | "changed" | "stale" | "busy"
  pence?: number
}

export type RepairRequest = Omit<AssessRequest, "action"> & { criteria: number[] }
export type RepairProposal = {
  status: "proposed"
  edits: (AgentEdit & { criteria: number[] })[]
  summary: string
  model: string
  pence: number
  ticket?: string
  replay?: IntelligencePreview & { expires: number }
}
export type RepairResult = IntelligencePreview | RepairProposal | EnforcementFailure
export type RepairDecision =
  | { action: "accept"; ticket: string; replayApproval?: string }
  | { action: "reject"; ticket: string; reason: string }
export type RepairDecisionResult =
  | { status: "saved"; revision: number | null; update?: ConfirmedDraft; replay?: IntelligenceResult }
  | EnforcementFailure

export const watchRuns = [1, 3, 5, 10] as const
export type PlaybookWatch = {
  version: number
  enabled: boolean
  playbook: PlaybookRef
  runs: number
  remaining: number
  runPence: number
  due: string | null
  charge: number | null
  state: "waiting" | "pending" | "running" | "completed" | "disabled" | "exhausted" | "budget" |
    "changed" | "unavailable" | "uncertain" | "invalidAnswer" | "withheld" | "skipped"
  last: { revision: number; findings: Assessment[]; pence: number } | null
}
export type WatchCommand =
  | { action: "read" }
  | { action: "disable"; version: number }
  | { action: "preview"; request: AssessRequest; version: number; runs: number; runPence: number }
  | { action: "enable"; ticket: string }
export type WatchResult =
  | { status: "preview"; ticket: string; quote: PlanCall }
  | { status: "ok"; watch: PlaybookWatch | null }
  | EnforcementFailure
