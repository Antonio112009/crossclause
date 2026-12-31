// SPDX-License-Identifier: AGPL-3.0-only
import type { BatchIssue, QuoteDetails } from "./memory-dashboard.ts"
import type { ProposalLocation, ProposalRoot } from "./proposal-impact.ts"

export type SemanticEdit = { location: ProposalRoot; original: string; replacement: string }
export type SemanticRequest = { locale: "en-GB" | "ru"; edits: SemanticEdit[] }
export type SemanticPassage = ProposalLocation & { key: string; candidate: boolean }
export type SemanticChange = { id: string; key: string; original: string; replacement: string }
export type SemanticEvidence = { passages: SemanticPassage[]; changes: SemanticChange[] }
export type SemanticFinding = {
  edit: string; target: string; quote: string
  reason: string; effect: string; check: string
}
export type SemanticSuggestion = SemanticFinding & { ticket: string; rejected?: true }
export type SemanticDecisionResult = { status: "confirmed"; id: string } |
  { status: "rejected" | "invalid" | "expired" | "denied" | "unavailable" | "stale" | "conflict" }
export type SemanticRemoval = { status: "removed" | "denied" | "invalid" | "unavailable" }
export type SemanticImpactResult =
  | { status: BatchIssue | "ambiguous" | "noCandidates"; pence?: number }
  | (QuoteDetails & { status: "preview"; maxPence: number; approval: string; candidates: number; clauses: number })
  | (SemanticEvidence & { status: "analysed"; model: string; pence: number; findings: SemanticSuggestion[] })
