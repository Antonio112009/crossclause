// SPDX-License-Identifier: AGPL-3.0-only
import type { AgentEdit } from "./agent-edits.ts"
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
  | { status: "reviewed"; findings: DealFinding[]; model: string; pence: number; resolution?: string }
export type DealReport = Extract<DealResult, { status: "reviewed" }>
export type DealTarget = Pick<DealFinding, "source" | "term" | "wording" | "topic"> & { finding: number; clause: string }
export type DealEdit = AgentEdit & { finding: number }
export type DealPlan = Exclude<DealResult, { status: "reviewed" }>
  | { status: "planned"; model: string; pence: number; summary: string
      proposal?: { ticket: string; edits: DealEdit[]; replay?: Extract<DealResult, { status: "preview" }> } }
export type DealDecision =
  | { ticket: string; action: "accept"; replayApproval?: string }
  | { ticket: string; action: "reject"; reason: string }
export type DealSaved =
  | { status: "saved"; revision: number | null; replay?: DealResult; targeted?: number[] }
  | { status: "invalid" | "denied" | "expired" | "stale" | "unavailable" | "uncertain" }

// The reference is the position in the original report, independent of sorting and filters.
export function dealTargets(findings: DealFinding[], sources: DealInput[]): DealTarget[] {
  return findings.flatMap(({ status, source, clause, term, wording, topic }, i) => {
    const input = sources[source - 1]
    return status === "conflict" && clause && input?.standing === "agreed" && input.priority === "source"
      ? [{ finding: i + 1, source, clause, term, wording, topic }] : []
  })
}

// A comparison may cite an earlier revision of this very agreement. Keep that
// revision pinned and advance only its freshness guard after our own write.
export function successorSource(input: DealInput, contractId: string): DealInput {
  return input.kind === "record" && input.id.toLowerCase() === contractId.toLowerCase()
    ? { ...input, head: input.head + 1 } : input
}

// A fresh assessment may change order, use a different quotation or reach
// the findings limit. Silence is never positive evidence of resolution.
export function compareDealReports(before: DealFinding[], after: DealFinding[], targeted: number[]) {
  const same = (a: DealFinding, b: DealFinding) =>
    a.source === b.source && a.topic === b.topic && a.term === b.term && a.clause === b.clause
  const extra = after.filter(row => row.status !== "aligned" &&
    !before.some(item => same(item, row) && item.status === row.status)).length
  const changes = targeted.map(id => {
    const old = before[id - 1]
    const matching = after.filter(row => same(old, row))
    const quote = matching.length === 1 ? matching[0].wording : undefined
    const state = matching.some(row => row.status !== "aligned") ? "outstanding"
      : quote && before.filter(row => same(old, row)).length === 1 ? "matched" : "unconfirmed"
    return { id, old, quote, state }
  })
  return { changes, extra }
}

export type DealProps = {
  href: string
  initial: DealBase
  models?: ModelChatOptions
  version: (id: string, revision: number) => Promise<DealVersion | null>
  review: (request: DealRequest, approval?: string) => Promise<DealResult>
  plan: (resolution: string, selected: number[], approval?: string) => Promise<DealPlan>
  decide: (input: DealDecision) => Promise<DealSaved>
  refresh: () => Promise<DealBase | null>
}
