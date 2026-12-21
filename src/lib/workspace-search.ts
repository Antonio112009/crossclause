// SPDX-License-Identifier: AGPL-3.0-only
import { parseCalendarDate } from "./calendar-date.ts"
import { parseDraftingBrief } from "./drafting-brief.ts"
import type { NoteReason } from "./clause-notes.ts"
import { contractTagLabel } from "./contract-tags.ts"
import type { ClauseId } from "./contract.ts"
import { parseGoverningLaw, type GoverningLaw } from "./governing-law.ts"
import { findStarterTemplate } from "./starter-templates.ts"

export const searchQueryLimit = 160
export const searchResultLimit = 20
export const searchKinds = ["project", "client", "folder", "template", "contract", "snapshot", "clause", "definition", "note", "question", "reply", "decision", "rationale"] as const

export type WorkspaceSearchLaw = GoverningLaw | "unset"

export function parseWorkspaceSearchLaw(code: unknown, name: unknown): WorkspaceSearchLaw | null | undefined {
  return code === "unset" ? "unset" : parseGoverningLaw(code, name)
}

export const searchApprovals = ["approved", "pending", "returned", "unsubmitted"] as const

export type WorkspaceSearchApproval = (typeof searchApprovals)[number]

export function isWorkspaceSearchApproval(value: unknown): value is WorkspaceSearchApproval {
  return searchApprovals.some(approval => value === approval)
}

export function parseWorkspaceSearchRole(value: unknown): string | null | undefined {
  if (value === null) return null
  const brief = parseDraftingBrief({ ourRole: value })
  return brief ? brief.ourRole ?? null : undefined
}

export function parseWorkspaceSearchTag(value: unknown): string | null | undefined {
  if (value === null || (typeof value === "string" && !value.trim())) return null
  return contractTagLabel(value) ?? undefined
}

export function parseWorkspaceSearchStarter(value: unknown): string | null | undefined {
  return value === null || value === "" ? null : findStarterTemplate(value)?.id
}

export type WorkspaceSearchDates = { start: string | null; end: string | null }

export function parseWorkspaceSearchDates(rawStart: unknown, rawEnd: unknown): WorkspaceSearchDates | undefined {
  const start = parseCalendarDate(rawStart)
  const end = parseCalendarDate(rawEnd)
  if (start === undefined || end === undefined || (start && end && start > end)) return
  return { start, end }
}

export type WorkspaceSearchQuery = { text: string; phrase: boolean }

export function parseWorkspaceSearch(value: unknown): WorkspaceSearchQuery | null {
  if (typeof value !== "string") return null
  const query = value.trim()
  if (!query || query.length > searchQueryLimit || query.includes("\0")) return null
  const phrase = query.startsWith('"') && query.endsWith('"')
  const text = phrase ? query.slice(1, -1).trim() : query
  return text && /[\p{L}\p{N}]/u.test(text) ? { text, phrase } : null
}

export type WorkspaceSearchHit = {
  kind: (typeof searchKinds)[number]
  projectId: string | null
  projectName: string
  archived: boolean
  contractId: string | null
  contractTitle: string | null
  revision: number | null
  clause: ClauseId | null
  noteId: string | null
  question?: { reason: Exclude<NoteReason, "note">; resolved: boolean }
  replyId?: string
  decision?: { id: string; question: string }
  rationaleId?: string
  snapshotId?: string
  clientId: string | null
  folderId: string | null
  template?: { id: string; version: number }
  starterVersion?: number
  catalogueHeading?: string
  title: string
  snippet: string | null
  approval: WorkspaceSearchApproval | null
  partyRole: string | null
  matchedDate: string | null
}

type SearchError = "unavailable" | "unverified" | "query" | "project" | "client" | "law" | "approval" |
  "role" | "tag" | "starter" | "purpose" | "dates" | "reviewAccess" | "roleAccess" | "failed"
export type WorkspaceSearchState = { hits: WorkspaceSearchHit[] | null; error?: SearchError }

export type RevisionSearchHit = { clause: ClauseId; title: string; snippet: string | null }
export type RevisionSearchState = { hits: RevisionSearchHit[] | null; error?: "query" | "unavailable" | "failed" }
