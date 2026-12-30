// SPDX-License-Identifier: AGPL-3.0-only
import type { ClauseId } from "./contract.ts"
import type { ReasoningDepth } from "./model-chat.ts"
import type { ScenarioRole } from "./scenarios.ts"

export type PartyFact = {
  party: "company" | "client"
  kind: "confirmed" | "unknown" | "hypothetical"
  text: string
  source: string
}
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
  href: string
  links: { to: string; type: string }[]
}
export type TestChain = ChainPassage[]
export type TestComparison = { before: TestChain; after: TestChain }
export type TestChange = "weaker" | "stronger" | "unchanged" | "unclear"
export type TestCitation = { side: "before" | "after"; key: string; quote: string }
export type TestFinding = {
  change: TestChange
  reason: string
  company: string
  client: string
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
