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
  strengthen?: true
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

export type SemanticPreview = { status: "preview"; model: string; provider: string; origin: string; depth: ReasoningDepth; retentionDays: number;
      instructions: string; input: string; bytes: number; maxPence: number; approval: string; clauseCount: number; context: SemanticContext }
export type SemanticProposal = {
  edits: import("./agent-edits.ts").AgentEdit[]
  ticket: string
  replay?: SemanticPreview
}
export type SemanticReading = {
  status: "reviewed"
  result: SemanticResult
  context: SemanticContext
  model: string
  revision: number
  pence: number
  proposal?: SemanticProposal
}

export type SemanticResponse =
  | SemanticPreview
  | SemanticReading
  | { status: "denied" | "invalid" | "budget" | "size" | "retention" | "expired" | "duplicate" | "unavailable" |
      "uncertain" | "withheld" | "invalidReview" | "empty" }

export type ReviewScenario = (request: SemanticRequest, approval?: string) => Promise<SemanticResponse>
export type SemanticDecision =
  | { ticket: string; action: "accept"; replayApproval?: string }
  | { ticket: string; action: "reject"; reason: string }
export type LocalCheck = import("./scenarios.ts").ScenarioCoverage | import("./company-experience.ts").ExperienceOutcome["status"]
export type SemanticDecisionResponse =
  | { status: "saved"; revision: number | null; local?: { before: LocalCheck; after: LocalCheck }
      update?: import("./draft-save.ts").ConfirmedDraft; replay?: SemanticResponse }
  | { status: "stale" | "invalid" | "denied" | "expired" | "unavailable" }
export type DecideScenario = (decision: SemanticDecision) => Promise<SemanticDecisionResponse>
export type SemanticAccess = {
  review: ReviewScenario
  models: ModelChatOptions
  decide?: DecideScenario
  onRevision: (next: import("./draft-save.ts").ConfirmedDraft) => void
}
