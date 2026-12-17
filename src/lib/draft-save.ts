// SPDX-License-Identifier: AGPL-3.0-only
import type { OrderedDraft } from "./contract"

export type DraftSave = { requestId: string; base: number; draft: OrderedDraft }
type DraftSaveResult =
  | { status: "saved"; revision: number; savedAt: string }
  | { status: "conflict"; revision: number }
  | { status: "unavailable" | "retry" }

export type StoredDraft = {
  title: string
  organisation: string
  project: string
  projectHref: string
  versionsHref: string
  revision: number
  savedAt: string
  canEdit: boolean
  save: (input: DraftSave) => Promise<DraftSaveResult>
}
