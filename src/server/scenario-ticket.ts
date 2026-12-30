// SPDX-License-Identifier: AGPL-3.0-only
import type { AgentEdit } from "../lib/agent-edits.ts"
import type { SemanticRequest } from "../lib/semantic-scenario.ts"
import { reviewTickets } from "./review-ticket.ts"

// A private, short-lived review stays in the open editor. The signature binds
// the entire server-anchored batch without storing a copy of the assessment.
export type ScenarioBatch = {
  batch: string
  request: SemanticRequest
  model: string
  edits: AgentEdit[]
  created: string
  version: number
  replayApproval?: string
}

export const { issue: issueScenarioTicket, read: readScenarioTicket } = reviewTickets<ScenarioBatch>("scenario-proposal-v1")
