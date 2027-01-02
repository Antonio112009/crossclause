// SPDX-License-Identifier: AGPL-3.0-only
import type { AttackSetup } from "./contract-attack.ts"
import type { AiField, AiPurpose, AiRoutes } from "./ai-policy.ts"
import type { ResearchSnapshot, ResearchTopic } from "./legal-research.ts"
import type { Conversation } from "./document-conversation.ts"
import type { ChatRange } from "./chat-quotes.ts"
import type { ClauseId } from "./contract.ts"

export const openAiModels = ["gpt-6.2-sol", "gpt-6.3-astra"] as const
export const reasoningDepths = ["auto", "low", "medium", "high"] as const
export type ReasoningDepth = typeof reasoningDepths[number]
export type ModelChoice = {
  id: string
  provider: string
  model: string
  origin: string
  retentionDays: number
  reasoning: boolean
  inputCents: number
  outputCents: number
}
export type OpenAiModel = typeof openAiModels[number]
export const modelFor = (purpose: AiPurpose, routes?: AiRoutes): string =>
  routes?.overrides[purpose] ?? routes?.defaultModel ?? (purpose === "review" ? "gpt-6.3-astra" : "gpt-6.2-sol")

export const depthFor = (task: AiPurpose, routes?: AiRoutes): ReasoningDepth =>
  routes?.depths?.[task] ?? routes?.defaultDepth ?? "auto"

export type ModelChatOptions = {
  organisationId: string
  projectId: string
  contractId: string
  fields: AiField[]
  purposes: AiPurpose[]
  routes?: AiRoutes
  models: ModelChoice[]
  research?: boolean
  simulation?: boolean
  experienceGenerator?: boolean
  semanticReview?: boolean
  memoryExtraction?: boolean
}
export type ModelQuestion = {
  conversation: string
  includeHistory?: boolean
  agent?: boolean
  consistency?: true
  attack?: AttackSetup
  research?: ResearchTopic
  route?: string
  depth?: ReasoningDepth
  purpose: AiPurpose
  field: Exclude<AiField, "history" | "negotiation" | "deal">
  revision: number
  clause?: string
  clauses?: ClauseId[]
  quotes?: ChatRange[]
  quoteHead?: number
  question: string
}
export type ModelUsage = {
  model: string
  provider: string
  depth: ReasoningDepth
  route: string
  purpose: AiPurpose
  field: ModelQuestion["field"]
  fields: AiField[]
  /** Direct selection only. Inherited categories remain in fields. Absent on legacy receipts. */
  wholeSelection?: boolean
  /** Combined quote coverage was checked for this turn and its inherited data. */
  quoteScopeChecked?: true
  /** Inherited drafting messages were restricted to the same editing task. */
  draftingHistoryChecked?: true
  historyCount: number
  pence: number
  inputTokens: number
  outputTokens: number
  cachedTokens: number | null
}
export type ModelResult =
  | { status: "preview"; model: string; provider: string; origin: string; depth: ReasoningDepth; bytes: number; input: string; instructions: string
      maxPence: number; pencePerDollar: number; approval: string; historyCount: number; research?: ResearchSnapshot; clauseCount?: number
      wholeSelection?: true }
  | { status: "answered"; conversation: Conversation }
  | { status: "denied"; needsReference?: true }
  | { status: "budget" | "size" | "retention" | "expired" | "duplicate" | "unavailable" | "uncertain" | "withheld" | "invalidEdits" | "researchScope" | "researchUnavailable" | "invalidResearch" | "reviewScope" | "invalidReview" }
