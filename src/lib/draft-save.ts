// SPDX-License-Identifier: AGPL-3.0-only
import type { ClauseId, OrderedDraft } from "./contract"

export type DraftSave = { requestId: string; base: number; draft: OrderedDraft }
export type ConfirmedDraft = { revision: number; draft: OrderedDraft; savedAt?: string }
export type DraftParticipant = { id: string; name: string; mode: "viewing" | "editing" }
type DraftSaveResult =
  | { status: "saved"; revision: number; savedAt: string }
  | { status: "conflict"; revision: number; current?: ConfirmedDraft }
  | { status: "unavailable" | "retry" }

export type StoredDraft = {
  title: string
  organisation: string
  project: string
  origin: string
  contractHref: string
  projectHref: string
  versionsHref: string
  revision: number
  savedAt: string
  fixed: boolean
  linkedClause?: ClauseId
  canEdit: boolean
  canExport: boolean
  save?: (input: DraftSave) => Promise<DraftSaveResult>
}
