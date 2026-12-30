// SPDX-License-Identifier: AGPL-3.0-only
import type { ClauseId } from "./contract.ts"

export type AgentEdit = {
  id: string
  clause: ClauseId
  label: string
  from: number
  to: number
  original: string
  replacement: string
  reason: string
  expectedEffect: string
  sources?: string[]
  status: "pending" | "accepted" | "rejected"
  proposalNumber?: number
  appliedRevision?: number
}

export type AgentDecision = {
  conversation: string
  turn: string
  edit: string
  revision: number
  status: "accepted" | "rejected"
  reason?: string
}

export type AgentDecisionResult =
  | { status: "saved"; number: number; revision: number | null }
  | { status: "invalid" | "stale" | "unavailable" }

// All offsets refer to the same source. Only earlier accepted siblings move this passage.
export function adjustedRange(edit: AgentEdit, all: readonly AgentEdit[]) {
  let shift = 0
  for (const other of all) {
    if (other.status === "accepted" && other.clause === edit.clause && other.to <= edit.from) {
      shift += other.replacement.length - (other.to - other.from)
    }
  }
  return { from: edit.from + shift, to: edit.to + shift }
}
