// SPDX-License-Identifier: AGPL-3.0-only
import type { ClauseId } from "./contract.ts"
import type { ModelChatOptions, ReasoningDepth } from "./model-chat.ts"
import type { ScenarioId, ScenarioRole } from "./scenarios.ts"

export type SemanticTarget =
  | { kind: "starter"; id: ScenarioId; version: number; answer: "yes" | "unknown" }
  | { kind: "company"; id: string; version: number }

export type SemanticRequest = {
  target: SemanticTarget
  role: ScenarioRole
  locale: "en-GB" | "ru"
  revision: number
  route: string
  depth: ReasoningDepth
}

export type SemanticContext = {
  event: string
  safeguards: string[]
  applicability: "yes" | "unknown"
  condition?: string
}

export type SemanticFinding = {
  criterion: number
  coverage: "supported" | "partial" | "conflict" | "adverse" | "missing" | "unclear"
  explanation: string
  risk: string
  question: string
  evidence: { clause: ClauseId; label: string; quote: string; effect: string }[]
}

export type SemanticResult = {
  summary: string
  findings: SemanticFinding[]
}

export type SemanticResponse =
  | { status: "preview"; model: string; provider: string; origin: string; depth: ReasoningDepth; retentionDays: number;
      instructions: string; input: string; bytes: number; maxPence: number; approval: string; clauseCount: number; context: SemanticContext }
  | { status: "reviewed"; result: SemanticResult; context: SemanticContext; model: string; revision: number; pence: number }
  | { status: "denied" | "invalid" | "budget" | "size" | "retention" | "expired" | "duplicate" | "unavailable" |
      "uncertain" | "withheld" | "invalidReview" | "empty" }

export type ReviewScenario = (request: SemanticRequest, approval?: string) => Promise<SemanticResponse>
export type SemanticAccess = { review: ReviewScenario; models: ModelChatOptions }
