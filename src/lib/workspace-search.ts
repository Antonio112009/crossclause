// SPDX-License-Identifier: AGPL-3.0-only
import { parseDraftingBrief } from "./drafting-brief.ts"
import type { ClauseId } from "./contract.ts"
import { parseGoverningLaw, type GoverningLaw } from "./governing-law.ts"

export const searchQueryLimit = 160
export const searchResultLimit = 20
export const searchKinds = {
  project: "Projects",
  client: "Clients",
  folder: "Folders",
  contract: "Contracts",
  clause: "Clauses",
  note: "Internal notes",
} as const

export type WorkspaceSearchLaw = GoverningLaw | "unset"

export function parseWorkspaceSearchLaw(code: unknown, name: unknown): WorkspaceSearchLaw | null | undefined {
  return code === "unset" ? "unset" : parseGoverningLaw(code, name)
}

export const searchApprovalLabels = {
  approved: "Approved internally",
  pending: "Awaiting review",
  returned: "Returned for revision",
  unsubmitted: "Unsubmitted",
} as const

export type WorkspaceSearchApproval = keyof typeof searchApprovalLabels

export function isWorkspaceSearchApproval(value: unknown): value is WorkspaceSearchApproval {
  return typeof value === "string" && Object.hasOwn(searchApprovalLabels, value)
}

export function parseWorkspaceSearchRole(value: unknown): string | null | undefined {
  if (value === null) return null
  const brief = parseDraftingBrief({ ourRole: value })
  return brief ? brief.ourRole ?? null : undefined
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
  kind: keyof typeof searchKinds
  projectId: string | null
  projectName: string
  archived: boolean
  contractId: string | null
  contractTitle: string | null
  revision: number | null
  clause: ClauseId | null
  noteId: string | null
  clientId: string | null
  folderId: string | null
  title: string
  snippet: string | null
  approval: WorkspaceSearchApproval | null
  partyRole: string | null
}

export type WorkspaceSearchState = { hits: WorkspaceSearchHit[] | null; error?: string }
