// SPDX-License-Identifier: AGPL-3.0-only
import type { TaskMetadata } from "./agent-task.ts"
import type { AttackSetup, Dispute } from "./contract-attack.ts"
import type { AgentEdit } from "./agent-edits.ts"
import type { ChatPassage } from "./document-conversation.ts"

export type ReviewFinding = {
  id: string
  kind: "contradiction" | "risk"
  severity: "high" | "medium" | "low"
  title: string
  party: string
  risk: string
  question: string
  dispute?: Dispute
  evidence: (ChatPassage & { quote: string })[]
  edits: AgentEdit[]
}
export type ContractReview = {
  task?: TaskMetadata
  clauseCount: number
  attack?: AttackSetup & { focusLabel?: string }
  findings: ReviewFinding[]
}

// An unchanged common reference is harmless. Neither correction may change
// evidence relied on by the other, even when their replacements do not overlap.
export function independentReviewFindings(a: ReviewFinding, b: ReviewFinding) {
  return !a.edits.some(edit => b.evidence.some(item => item.clause === edit.clause)) &&
    !b.edits.some(edit => a.evidence.some(item => item.clause === edit.clause))
}

export type ReviewDecision = {
  conversation: string
  turn: string
  finding: string
  revision: number
  status: "accepted" | "rejected"
  reason?: string
}
export type ReviewDecisionResult =
  | { status: "saved"; numbers: Record<string, number>; revision: number | null }
  | { status: "invalid" | "stale" | "unavailable" }
