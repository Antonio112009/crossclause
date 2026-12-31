// SPDX-License-Identifier: AGPL-3.0-only
import type { TaskRequest } from "./agent-task.ts"
import type { ReviewPlanRequest } from "./chat-review-plan.ts"
import type { ResearchSnapshot } from "./legal-research.ts"

export type BackgroundSubmission = {
  request: ReviewPlanRequest | TaskRequest
  approval: string
  snapshot?: ResearchSnapshot
}

export type BackgroundResult =
  | { status: "queued"; id: string }
  | { status: "denied" | "invalid" | "duplicate" | "stale" | "expired" | "budget" | "uncertain" }

export type BackgroundCommand = "pause" | "resume" | "cancel"
