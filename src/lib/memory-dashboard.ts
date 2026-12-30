// SPDX-License-Identifier: AGPL-3.0-only
import type { MemoryFact, SavedTest, TestImpact, TestRef } from "./contract-tests.ts"
import type { ReasoningDepth } from "./model-chat.ts"

export type AgreementRef = { projectId: string; contractId: string }
export type ProfileFact = MemoryFact & AgreementRef & { history: MemoryFact[] }
export type MemoryConflict = { left: string; right: string; reason: "reported" | "opposite" | "quantity" }
export type DashboardProfiles = {
  facts: ProfileFact[]
  clients: { id: string; name: string }[]
  conflicts: MemoryConflict[]
}
export type DashboardTest = { test: SavedTest; impact: TestImpact }
export type DashboardAgreement = AgreementRef & {
  revision: number
  title: string
  project: string
  clientIds: string[]
  tests: DashboardTest[]
}
export type DashboardData = DashboardProfiles & { agreements: DashboardAgreement[] }

export type BatchItem = AgreementRef & { revision: number; test: TestRef }
export type BatchRequest = { mode: "local" | "ai"; locale: "en-GB" | "ru"; items: BatchItem[]; approval?: string }
export type QuoteDetails = {
  model: string; provider: string; origin: string; depth: ReasoningDepth; retentionDays: number
  instructions: string; input: string; bytes: number
}
export type QuotedTest = {
  maxPence: number
  details?: QuoteDetails
  revisions: { side: "before" | "after"; contract: string; revision: number; href: string }[]
}
export type BatchReceipt = {
  status: "quoted"; maxPence: number; approval: string; expires: string; quotes: QuotedTest[]
}
export type BatchIssue = "denied" | "invalid" | "stale" | "budget" | "size" | "retention" | "expired" | "duplicate" |
  "unavailable" | "uncertain" | "withheld" | "invalidReview" | "empty" | "memoryChanged" | "incomplete"
export type BatchOutcome = {
  status: "recorded" | "reviewed" | "skipped" | BatchIssue
  pence?: number
  summary?: string
  changes?: { added: number; changed: number; removed: number }
}
export type BatchResponse = BatchReceipt | { status: "finished"; outcomes: BatchOutcome[] } |
  { status: "blocked"; reason: BatchIssue; index?: number }
export type RunBatch = (request: BatchRequest) => Promise<BatchResponse>
