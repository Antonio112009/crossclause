// SPDX-License-Identifier: AGPL-3.0-only
import type { AgentEdit } from "./agent-edits.ts"
import type { ClauseId } from "./contract.ts"
import type { MemoryFact, TestRef } from "./contract-tests.ts"
import type { AgreementRef, BatchIssue, QuoteDetails } from "./memory-dashboard.ts"

export type ImpactFact = AgreementRef & { fact: TestRef }
export type ImpactAnchor = AgreementRef & { revision: number; clause: ClauseId }
export type ImpactClause = ImpactAnchor & {
  number: string; title: string; href: string
  tests: string[]; terms: string[]
}
export type ImpactAgreement = AgreementRef & {
  project: string; title: string; revision: number; clauses: ImpactClause[]; missing: string[]
}
export type ImpactScan = { status: "scanned"; agreements: ImpactAgreement[]; previous?: MemoryFact; current: MemoryFact }
export type ImpactRequest = ImpactFact & { roots: ImpactAnchor[]; locale: "ru" | "en-GB" }
export type ImpactPassage = ImpactAnchor & {
  key: string; contract: string; number: string; title: string; text: string; href: string; root: boolean
  links: { to: string; type: string }[]
}
export type ImpactRisk = {
  level: "high" | "medium" | "low" | "unclear"
  reason: string; company: string; counterparty: string
  evidence: { key: string; quote: string }[]
}
export type ImpactEdit = AgentEdit & { key: string }
export type ImpactReport = { summary: string; risks: ImpactRisk[]; edits: ImpactEdit[] }
export type ImpactFailure = { status: BatchIssue; pence?: number }
export type ImpactResult = ImpactFailure | (QuoteDetails & {
  status: "preview"; maxPence: number; approval: string; passages: ImpactPassage[]
}) | (ImpactReport & {
  status: "analysed"; model: string; pence: number; passages: ImpactPassage[]; ticket?: string; conditional: boolean
})
export type ImpactDecision = ImpactFailure | { status: "saved"; revisions: (AgreementRef & { revision: number })[] }
export type ImpactOperation = { action: "scan"; target: ImpactFact } |
  { action: "analyse"; request: ImpactRequest; approval?: string } |
  { action: "accept"; target: ImpactFact; ticket: string }
export type ImpactResponse = ImpactScan | ImpactResult | ImpactDecision
export type RunImpact = (operation: ImpactOperation) => Promise<ImpactResponse>
