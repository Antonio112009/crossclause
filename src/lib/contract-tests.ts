// SPDX-License-Identifier: AGPL-3.0-only
import type { ClauseId } from "./contract.ts"
import type { ReasoningDepth } from "./model-chat.ts"
import type { ScenarioRole } from "./scenarios.ts"

export type PartyFact = {
  /** The stored client slot belongs to the counterparty, whatever our role. */
  party: "company" | "client"
  kind: "confirmed" | "unknown" | "hypothetical"
  text: string
  source: string
}
export const counterparty = (role: ScenarioRole) => role === "supplier" ? "client" : "supplier"
export type TestDefinition = {
  title: string
  role: ScenarioRole
  clause: ClauseId
  expectation: string
  facts: PartyFact[]
  baseline: number
}
export type TestRef = { id: string; version: number }
export type SavedTest = TestRef & { definition: TestDefinition; updated: string }
export type ChainPin = { projectId: string; contractId: string; revision: number; requestId: string }
export type ChainPassage = {
  key: string
  contract: string
  revision: number
  number: string
  title: string
  text: string
  wordingId: string
  href: string
  links: { to: string; type: string }[]
}
export type TestChain = ChainPassage[]
export type TestComparison = { before: TestChain; after: TestChain }

export function changedLinks(a: ChainPassage, b: ChainPassage) {
  const keys = (item: ChainPassage) => item.links.map(link => link.to + "/" + link.type).sort()
  return JSON.stringify(keys(a)) !== JSON.stringify(keys(b))
}

export function passageChange(a?: ChainPassage, b?: ChainPassage) {
  if (!a) return "added"
  if (!b) return "removed"
  if (a.title !== b.title || changedLinks(a, b) || (a.wordingId ?? a.text) !== (b.wordingId ?? b.text)) return "changed"
  return a.text === b.text && a.number === b.number ? "same" : "renumbered"
}
export type TestChange = "weaker" | "stronger" | "unchanged" | "unclear"
export type TestCitation = { side: "before" | "after"; key: string; quote: string }
export type TestFinding = {
  change: TestChange
  reason: string
  company: string
  counterparty: string
  next: string
  evidence: TestCitation[]
}
export type TestAssessment = { summary: string; findings: TestFinding[]; conditional: boolean }
export type TestOperation =
  | { action: "list" }
  | { action: "save"; revision: number; definition: TestDefinition; test?: TestRef }
  | { action: "delete"; test: TestRef }
  | { action: "compare"; revision: number; test: TestRef }
  | { action: "review"; revision: number; test: TestRef; locale: "en-GB" | "ru"; route: string; depth: ReasoningDepth; approval?: string }

export type TestResponse =
  | { status: "listed"; tests: SavedTest[] }
  | { status: "saved"; test: SavedTest }
  | { status: "deleted" }
  | { status: "compared"; comparison: TestComparison }
  | { status: "preview"; model: string; provider: string; origin: string; depth: ReasoningDepth; retentionDays: number;
      instructions: string; input: string; bytes: number; maxPence: number; approval: string; comparison: TestComparison }
  | { status: "reviewed"; model: string; pence: number; assessment: TestAssessment; comparison: TestComparison }
  | { status: "denied" | "stale" | "limit" | "incomplete" | "invalid" | "budget" | "size" | "retention" | "expired" |
      "duplicate" | "unavailable" | "uncertain" | "withheld" | "invalidReview" | "empty" }
export type RunContractTest = (operation: TestOperation) => Promise<TestResponse>
