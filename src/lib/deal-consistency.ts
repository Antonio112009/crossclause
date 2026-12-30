// SPDX-License-Identifier: AGPL-3.0-only
import type { ModelChatOptions, ReasoningDepth } from "./model-chat.ts"
import type { NegotiationResult } from "./negotiation.ts"

export const dealSourceLimit = 6
export const dealTextLimit = 120000
export const dealFindingLimit = 12
export type DealStanding = "agreed" | "proposed" | "unknown" | "example"
export type DealPriority = "unknown" | "source" | "contract"
export type DealKind = "proposal" | "correspondence" | "prior" | "agreement"
export type DealInput = { priority: DealPriority } & (
  | { kind: DealKind; standing: DealStanding; text: string }
  | { kind: "record"; standing: DealStanding; id: string; head: number; revision: number; clause: string | null }
  | { kind: "round"; standing: "agreed"; latest: number; number: number; clauseId: string }
)
export type DealClause = { id: string; clause: string; heading: string; text: string }
export type DealRecord = { id: string; title: string; head: number }
export type DealVersion = DealRecord & { revision: number; savedAt: string; clauses: DealClause[] }
export type DealTerm = { number: number; clauseId: string; clause: string; heading: string; agreed: string }
export type DealBase = {
  current: DealVersion
  records: DealRecord[]
  latest: number
  terms: DealTerm[]
}
export type DealRequest = {
  revision: number
  locale: "en-GB" | "ru"
  route: string
  depth: ReasoningDepth
  sources: DealInput[]
}
export type DealContext = {
  clauses: Omit<DealClause, "id">[]
  sources: { source: number; kind: DealInput["kind"]; standing: DealStanding; priority: DealPriority; text: string }[]
}
export type DealFinding = {
  source: number
  term: string
  clause: string | null
  wording: string
  status: "conflict" | "missing" | "unclear" | "aligned" | "exception"
  topic: "price" | "payment" | "scope" | "dates" | "liability" | "other"
  impact: string
  action: string
}
export type DealResult = Exclude<NegotiationResult, { status: "reviewed" }>
  | { status: "reviewed"; findings: DealFinding[]; model: string; pence: number }
export type DealProps = {
  href: string
  initial: DealBase
  models?: ModelChatOptions
  version: (id: string, revision: number) => Promise<DealVersion | null>
  review: (request: DealRequest, approval?: string) => Promise<DealResult>
  refresh: () => Promise<DealBase | null>
}
