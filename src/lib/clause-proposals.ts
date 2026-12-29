// SPDX-License-Identifier: AGPL-3.0-only
import { validClauseNoteRange, type ClauseNoteRange } from "./clause-notes.ts"

export const proposalReplacementLimit = 1500
export const proposalExplanationLimit = 2000

export type ProposalResult =
  | { status: "saved"; id: string; number: number }
  | { status: "invalid" | "conflict" | "unavailable" }

export type OpenClauseProposal = {
  number: number
  baseRevision: number
  status: "proposed" | "held"
  original: string
  replacement: string
  range: ClauseNoteRange | null
}

export type OpenClauseProposals = { entries: OpenClauseProposal[]; next: number | null }

export function proposalRange(from: unknown, to: unknown) {
  if (typeof from !== "string" || typeof to !== "string" ||
    !/^[1-9]\d{0,6}$/.test(from) || !/^[1-9]\d{0,6}$/.test(to)) return null
  const range = { from: Number(from), to: Number(to) }
  return validClauseNoteRange(range) ? range : null
}

export function proposalReplacement(value: unknown) {
  if (typeof value !== "string" || !value.trim() || value.length > proposalReplacementLimit ||
    /[\u0000-\u001f\u007f\ud800-\udfff\ufffe\uffff]/u.test(value)) return null
  return value
}
