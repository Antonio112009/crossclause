// SPDX-License-Identifier: AGPL-3.0-only
import type { ReasoningDepth } from "./model-chat.ts"
import type { Simulation, SimulationResult } from "./simulation.ts"

/** Constructed by the server from the bound review step and its selected inputs. */
export type PlanSimulationInput = {
  id: string
  conversation: string
  revision: number
  issue: string
  role: "supplier" | "client"
  route: string
  depth: ReasoningDepth
  contractCreated: string
  version: number
  issued: string
  locale: "ru" | "en-GB"
}

export type PlanSimulationStage = {
  status: "stage"
  simulation: Simulation
  preview: Extract<SimulationResult, { status: "preview" }>
  pence: number
}
