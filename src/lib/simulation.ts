// SPDX-License-Identifier: AGPL-3.0-only
import type { ChatPassage } from "./document-conversation.ts"
import type { ReasoningDepth } from "./model-chat.ts"

export const sides = ["claimant", "respondent"] as const
export type Side = typeof sides[number]
export type SimulationRole = Side | "arbiter"
export type SimulationSetup = {
  claimant: string
  respondent: string
  issue: string
  facts: string
  assumptions: string
  evidence: string
  focus?: string
  rounds: number
  human?: Side
  routes: Record<SimulationRole, string>
}
export type Citation = ChatPassage & { quote: string }
export type Statement = {
  side: Side
  round: number
  model?: string
  argument: string
  citations: Citation[]
}
type Position = { strength: string; weakness: string; concession: string }
export type Assessment = {
  claimant: Position
  respondent: Position
  disputed: string
  missing: string
  reasoning: string
  amendment?: string
  effect?: string
  model: string
  citations: Citation[]
}
export type Dispatch = {
  role: SimulationRole
  model: string
  provider: string
  origin: string
  depth: ReasoningDepth
  maxPence: number
  bytes: number
  retentionDays: number
  instructions: string
  input: string
}
export type Charge = Pick<Dispatch, "role" | "model" | "provider" | "depth" | "maxPence"> & {
  id: string
  round: number
  pence?: number
  status: "pending" | "settled" | "invalid" | "uncertain" | "withheld"
}
export type Simulation = {
  id: string
  /** Present until the case is continued separately from its originating plan. */
  reviewPlanBinding?: string
  revision: number
  version: number
  setup: SimulationSetup
  focusLabel?: string
  statements: Statement[]
  charges: Charge[]
  assessment?: Assessment
  stopped?: boolean
  pendingUntil?: number
}

export type SimulationCommand = { conversation: string } & (
  | { action: "list" }
  | { action: "start"; id: string; revision: number; setup: SimulationSetup }
  | { action: "stop"; id: string; version: number }
  | { action: "advance"; id: string; version: number; humanText?: string; approval?: string }
)
export type SimulationError = "denied" | "invalid" | "stale" | "budget" | "size" | "retention" | "unavailable" | "expired" | "withheld" | "busy"
export type SimulationResult =
  | { status: "listed"; simulations: Simulation[] }
  | { status: "saved"; simulation: Simulation }
  | { status: "preview"; calls: Dispatch[]; approval: string; limitPence: number; committedPence: number }
  | { status: SimulationError }

export function simulationStep(run: Simulation) {
  for (let round = 1; round <= run.setup.rounds; round++) {
    const missing = sides.filter(side => !run.statements.some(s => s.round === round && s.side === side))
    if (missing.length) return { round, missing, assessment: false }
  }
  return { round: run.setup.rounds, missing: [], assessment: true }
}

export function committedPence(run: Simulation) {
  return run.charges.reduce((sum, charge) => sum + (charge.pence ?? charge.maxPence), 0)
}
