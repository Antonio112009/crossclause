// SPDX-License-Identifier: AGPL-3.0-only
import type { ClauseId } from "./contract.ts"

export const scenarioVersion = 1
export const scenarioIds = ["materials", "silence", "staff", "outage", "pricing", "source", "unpaid", "termination", "partial", "insolvency"] as const
export type ScenarioId = typeof scenarioIds[number]
export type ScenarioRole = "supplier" | "client"
export type ScenarioAnswer = "yes" | "no" | "unknown"
export type ScenarioSettings = {
  role: ScenarioRole
  selected: ScenarioId[]
  answers: Record<ScenarioId, ScenarioAnswer>
  baseline: number
  automatic: boolean
}

export type ScenarioPassage = { clause: ClauseId; label: string; text: string }
export type ScenarioSignal = {
  clause: ClauseId
  quote: string
  kind: "protection" | "exposure" | "mention"
  aspect?: "payment" | "usage"
  days?: number
  clock?: "calendar" | "business"
}
export type ScenarioLink = { revision: number; clause: ClauseId; label: string; excerpt?: string }
export type ScenarioEvidence = ScenarioSignal & ScenarioLink
export type ScenarioCoverage = "protected" | "exposed" | "conflict" | "partial" | "missing"
export type ScenarioReading = { coverage: ScenarioCoverage; evidence: ScenarioEvidence[] }
export type ScenarioChange = "new" | "weaker" | "remaining" | "resolved" | "stronger" | "steady" | "review" | "unverified" | "failed" | "initial"
export type ScenarioReason = "adverse" | "lost" | "longer" | "shorter" | "added" | "removed" | "linked" | "wording" |
  "conflict" | "gap" | "unchanged" | "unknown" | "failure" | "first"
export type ScenarioFinding = {
  id: ScenarioId
  change: ScenarioChange
  tentative?: ScenarioChange
  reason: ScenarioReason
  before?: ScenarioReading
  after?: ScenarioReading
  paths: ScenarioLink[][]
}
export type ScenarioReport = {
  revision: number
  baseline: number
  role: ScenarioRole
  findings: ScenarioFinding[]
  unmatched: ScenarioLink[]
}

export type ScenarioBasis = { status: "ready"; draft: import("./contract.ts").OrderedDraft } |
  { status: "denied" | "unavailable" }
export type LoadScenarioBasis = (baseline: number, revision: number) => Promise<ScenarioBasis>

export type ScenarioLibraryProps = {
  semantic?: import("./semantic-scenario.ts").SemanticAccess
  href: string
  revision: number
  unsaved: boolean
  history?: import("react").ReactNode
  settings: ScenarioSettings
  configure: (next: ScenarioSettings) => void
  run: (ids?: ScenarioId[]) => void
  busy: boolean
  error?: "denied" | "unavailable"
  report?: ScenarioReport
  notice?: string
  affected: ScenarioId[]
  stale: boolean
}
