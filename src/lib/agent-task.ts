// SPDX-License-Identifier: AGPL-3.0-only
import type { ModelResult, ReasoningDepth } from "./model-chat.ts"
import type { ReviewDecisionResult } from "./contract-review.ts"
import type { ConfirmedDraft } from "./draft-save.ts"
import type { Conversation } from "./document-conversation.ts"

export type TaskMetadata =
  | { kind: "repair" }
  | { kind: "recheck"; turn: string; finding: string; revision: number }

export type TaskRequest = {
  conversation: string
  revision: number
  locale: "en-GB" | "ru"
} & (
  | { action: "repair"; goal: string; route: string; depth: ReasoningDepth }
  | { action: "apply" | "recheck"; turn: string; finding: string }
)

export type TaskPreview = Extract<ModelResult, { status: "preview" }> & {
  revision: number
  priorPence: number
  retentionDays: number
  expires: string
}
export type TaskFailure = Exclude<ModelResult["status"], "preview" | "answered"> | "stale" | "invalid"
export type TaskResponse =
  | TaskPreview
  | { status: "answered"; conversation: Conversation; pence: number }
  | { status: "saved"; decision: Extract<ReviewDecisionResult, { status: "saved" }>; update?: ConfirmedDraft
      conversation?: Conversation; problem?: TaskFailure; pence?: number }
  | { status: TaskFailure; pence?: number }
