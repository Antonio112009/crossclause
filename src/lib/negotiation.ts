// SPDX-License-Identifier: AGPL-3.0-only
import type { ModelChatOptions, ReasoningDepth } from "./model-chat.ts"

export type NegotiationClause = {
  id: string
  clause: string
  heading: string
  text: string
  current: string | null
  conflict: boolean
}

export type ReturnChange = {
  clause: string | null
  incoming: string
  kind: "replace" | "add" | "omit" | "move"
  uncertain: boolean
}

export const negotiationBatchLimit = 3
export const incomingLimit = 120000

export type NegotiationBase = {
  sent: number
  revision: number
  clauses: NegotiationClause[]
  savedAt: string
}

export type NegotiationRequest = {
  sent: number
  revision: number
  route: string
  depth: ReasoningDepth
  role: "supplier" | "client"
  locale: "en-GB" | "ru"
  replyLocale: "en-GB" | "ru"
  changes: ReturnChange[]
}

export type NegotiationFinding = {
  severity: "low" | "medium" | "high"
  purpose: string
  rationale: string
  ourRisk: string
  theirRisk: string
  question: string
  counter: string
  replyReason: string
}

export type NegotiationResult =
  | { status: "preview"; model: string; provider: string; origin: string; depth: ReasoningDepth; retentionDays: number
      instructions: string; input: string; bytes: number; maxPence: number; approval: string }
  | { status: "reviewed"; findings: NegotiationFinding[]; model: string; pence: number }
  | { status: "denied" | "invalid" | "budget" | "size" | "retention" | "expired" | "duplicate" |
      "unavailable" | "uncertain" | "withheld" | "invalidReview" | "empty" }

export type NegotiationOffer = {
  id: string
  sent: number
  revision: number
  clause: string
  incoming: string
  replacement: string
  reason: string
  source: string
}

export type NegotiationProps = {
  history: import("./negotiation-history.ts").HistoryAccess
  letters: Record<"en-GB" | "ru", Record<string, string>>
  title: string
  href: string
  initial: NegotiationBase
  models?: ModelChatOptions
  loadBase: (sent: number) => Promise<NegotiationBase | null>
  review: (request: NegotiationRequest, approval?: string) => Promise<NegotiationResult>
  propose: (offer: NegotiationOffer) => Promise<{ status: "saved"; number: number } | { status: "conflict" | "unavailable" | "invalid" }>
}
