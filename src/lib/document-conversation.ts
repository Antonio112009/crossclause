// SPDX-License-Identifier: AGPL-3.0-only
import type { AgentEdit } from "./agent-edits.ts"
import type { ClauseId } from "./contract.ts"
import type { ClauseNoteRange } from "./clause-notes.ts"
import type { ChatRange } from "./chat-quotes.ts"
import type { ContractReview } from "./contract-review.ts"
import type { LegalResearch } from "./legal-research.ts"
import type { ModelUsage } from "./model-chat.ts"
import type { PlanRecord } from "./chat-review-plan.ts"

export type ChatPassage = { clause: ClauseId; revision: number; label: string; range?: ClauseNoteRange; selection?: true }
export type CitationRequest = { conversation: string; id: string; index: number; quoteHead: number }
export type ResolvedCitation = Pick<ChatPassage, "clause" | "revision"> & (
  { kind: "clause"; number: string; heading: string; total: number } |
  { kind: "quote"; range: ClauseNoteRange; label: string; text: string; wordingSize: number }
)
export type ChatMessage = {
  id: string
  role: "user" | "assistant"
  text: string
  passages?: ChatPassage[]
  turnId?: string
  edits?: AgentEdit[]
  research?: LegalResearch
  review?: ContractReview
  plan?: PlanRecord
  usage?: ModelUsage & { revision: number; createdAt: string }
}
export type Conversation = { id: string; name: string; isDefault: boolean; messages: ChatMessage[] }
export type ConversationQuestion = {
  conversation: string
  id: string
  text: string
  revision: number
  clause?: ClauseId
  clauses?: ClauseId[]
  quotes?: ChatRange[]
  quoteHead?: number
}
