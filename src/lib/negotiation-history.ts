// SPDX-License-Identifier: AGPL-3.0-only
import type { NegotiationBase, NegotiationRequest, NegotiationResult, ReturnChange } from "./negotiation.ts"

export type RedLine = { kind: "payment" | "protect" | "avoid" | "custom"; value: string }
export type Concession = "none" | "us" | "them" | "both"
export type RoundPoint = {
  change: ReturnChange | { kind: "same"; clause: string; incoming: string; uncertain: false }
  position: "" | "accept" | "decline" | "clarify" | "counter"
  subject: string
  reason: string
  question: string
  counter: string
  concession: Concession
  agreed: string
}
export type RoundInput = {
  id: string
  revision: number
  sent: number
  previous: number
  policy: number
  label: string
  party: string
  date: string
  role: "supplier" | "client"
  points: RoundPoint[]
  reply: string
}
export type StoredPoint = RoundPoint & { clauseId: string | null; heading: string; original: string }
export type RoundRecord = Omit<RoundInput, "points"> & { points: StoredPoint[] }
export type RoundSummary = Pick<RoundInput, "revision" | "sent" | "policy" | "label" | "party" | "date" | "role"> & {
  number: number
  author: string
  savedAt: string
  count: number
  concessions: number
  agreements: number
}
export type SavedRound = RoundSummary & { points: StoredPoint[]; reply: string }
export type PriorTerm = {
  number: number
  clauseId: string | null
  clause: string | null
  heading: string
  agreed: string
  concession: Concession
  wording: string
  role: RoundInput["role"]
}
export type NegotiationLedger = {
  latest: number
  policy: number
  owner: boolean
  rules: RedLine[]
  terms: PriorTerm[]
}
export type PolicyInput = { id: string; policy: number; rules: RedLine[] }
export type LedgerResult = { status: "saved"; number: number } | { status: "invalid" | "conflict" | "denied" | "unavailable" }
export type StrategyRequest = Omit<NegotiationRequest, "changes" | "replyLocale"> & {
  previous: number
  policy: number
  points: RoundPoint[]
  reply: string
}
export type StrategyFinding = {
  item: number
  source: "client" | "position" | "reply"
  status: "breach" | "weaker" | "unclear" | "unchanged"
  rule: number | null
  round: number | null
  evidence: string
  risk: string
  action: string
}
export type StrategyResult = Exclude<NegotiationResult, { status: "reviewed" }>
  | { status: "reviewed"; findings: StrategyFinding[]; model: string; pence: number }
export type HistoryAccess = {
  initial: NegotiationLedger
  refresh: () => Promise<NegotiationLedger | null>
  list: (before?: number) => Promise<RoundSummary[] | null>
  open: (number: number) => Promise<SavedRound | null>
  save: (input: RoundInput) => Promise<LedgerResult>
  setRules: (input: PolicyInput) => Promise<LedgerResult>
  assess: (input: StrategyRequest, approval?: string) => Promise<StrategyResult>
}
export type WarningInput = {
  base: NegotiationBase
  ledger: NegotiationLedger
  points: RoundPoint[]
  reply: string
  role: RoundInput["role"]
}
