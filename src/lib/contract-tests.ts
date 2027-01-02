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
  memory?: TestRef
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
export type ChainPin = {
  projectId: string; contractId: string; revision: number; requestId: string
  /** Exact outgoing confirmations used in this walk. Older pins had none. */
  semantic?: string[]
}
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
export type TestComparison = { before: TestChain; after: TestChain; stamp: string }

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
export type MemoryInput = Pick<PartyFact, "kind" | "text" | "source"> & { clientId: string | null }
export type MemoryFact = MemoryInput & TestRef & { updated: string }
export type MemoryData = { facts: MemoryFact[]; clients: { id: string; name: string }[] }
export function memoryClientLabel(client: MemoryData["clients"][number], clients: MemoryData["clients"]) {
  const namesakes = clients.filter(entry => entry.id !== client.id && entry.name === client.name)
  if (!namesakes.length) return client.name
  let length = 8
  while (length < client.id.length && namesakes.some(entry => entry.id.startsWith(client.id.slice(0, length)))) length++
  return client.name + " · " + client.id.slice(0, length)
}

export type MemoryOperation =
  | { action: "memory"; targets?: { projectId: string; contractId: string; clientId: string | null }[] }
  | { action: "remember"; fact: MemoryInput; ref?: TestRef; conflicts?: TestRef[] }
  | { action: "forget"; ref: TestRef }
export type MemoryResponse = ({ status: "memory" } & MemoryData) | { status: "invalid" | "stale" | "denied" | "limit" }

export type HistoryCitation = Pick<ChainPassage, "key" | "href" | "number" | "contract" | "revision"> & { side: "before" | "after" }
export type HistoryRun = {
  id: string
  date: string
  version: number
  revision: number
  definition: TestDefinition
  evaluation?: { assessment: TestAssessment; model: string; pence: number; citations: HistoryCitation[] }
}
export type ImpactReason = "wording" | "inputs" | "memory" | "unavailable" | "ai"
export type TestImpact = TestRef & { reasons: ImpactReason[]; stamp?: string; checked?: { date: string; revision: number; ai: boolean } }
export type TrackingOperation =
  | { action: "impact"; revision: number }
  | { action: "history" | "clearHistory"; test: TestRef }
  | { action: "record"; revision: number; test: TestRef; stamp: string }
  | { action: "replay"; test: TestRef; id: string }

export type TestOperation =
  | MemoryOperation | TrackingOperation
  | { action: "list" }
  | { action: "save"; revision: number; definition: TestDefinition; test?: TestRef }
  | { action: "delete"; test: TestRef }
  | { action: "compare"; revision: number; test: TestRef }
  | { action: "review"; revision: number; test: TestRef; locale: "en-GB" | "ru"; route: string; depth: ReasoningDepth; approval?: string }

export type TestResponse =
  | MemoryResponse
  | { status: "impact"; tests: TestImpact[] }
  | { status: "history"; runs: HistoryRun[] }
  | { status: "replayed"; snapshot: TestComparison }
  | { status: "recorded" }
  | { status: "memoryChanged" }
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
