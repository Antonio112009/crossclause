// SPDX-License-Identifier: AGPL-3.0-only
import type { PartyFact, TestRef } from "./contract-tests.ts"
import type { ReasoningDepth } from "./model-chat.ts"

export type ExtractionRequest = {
  revision: number
  locale: "en-GB" | "ru"
  route: string
  depth: ReasoningDepth
  message: string
  clientId: string | null
  compare: TestRef[]
  approval?: string
}
export type SuggestedFact = Pick<PartyFact, "party" | "kind" | "text"> & {
  quote: string
  reason: string
  scope: "standing" | "deal" | "unclear"
  relation: "new" | "conflict" | "duplicate" | "clarify"
  matches: TestRef[]
}
export type RecheckTarget = {
  href: string
  projectId: string
  contractId: string
  title: string
  project: string
  reason: "linked" | "wording" | "client"
  test?: string
  term?: string
}
export type ExtractionPreview = {
  status: "preview"
  model: string
  provider: string
  origin: string
  depth: ReasoningDepth
  retentionDays: number
  instructions: string
  input: string
  bytes: number
  maxPence: number
  approval: string
}
export type ExtractionResult = {
  status: "extracted"
  model: string
  pence: number
  suggestions: (SuggestedFact & { targets: RecheckTarget[] })[]
}
export type ExtractionResponse =
  | ExtractionPreview | ExtractionResult
  | { status: "invalidReview"; model: string; pence: number }
  | { status: "denied" | "invalid" | "budget" | "size" | "retention" | "expired" | "duplicate" | "unavailable" |
      "uncertain" | "withheld" | "empty" | "stale" }
export type ExtractMemory = (request: ExtractionRequest) => Promise<ExtractionResponse>
