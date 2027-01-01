// SPDX-License-Identifier: AGPL-3.0-only
import type { ClauseNoteRange, NoteReason } from "./clause-notes"
import type { ContractTabScope } from "./contract-tabs"
import type { ClauseId, OrderedDraft } from "./contract"
import type { IntegrityStarter, UnfilledMarker } from "./draft-integrity"
import type { DraftingGuidance } from "./drafting-questions"
import type { RevisionLetterhead } from "./letterheads"
import type { ReviewDates } from "./review-dates"
import type { TextVariable, TextVariableSources } from "./text-variables"
import type { WorkspaceMenuContent } from "./workspace-menu"

export type DraftSave = { requestId: string; base: number; draft: OrderedDraft; editorSessionId?: string }
export type ConfirmedDraft = { revision: number; draft: OrderedDraft; savedAt?: string; governingLaw?: string | null; letterhead?: RevisionLetterhead | null; reviewDates?: ReviewDates; briefRole?: string | null }
export type DraftCursor = { revision: number; anchor: number; head: number }
export type DraftParticipant = { id: string; name: string; mode: "viewing" | "editing"; cursor?: DraftCursor }

export function validDraftCursor(value: unknown): value is DraftCursor {
  if (!value || typeof value !== "object") return false
  const { revision, anchor, head } = value as Partial<DraftCursor>
  const positiveInteger = (candidate: unknown, maximum: number) =>
    typeof candidate === "number" && Number.isInteger(candidate) && candidate >= 1 && candidate <= maximum
  return positiveInteger(revision, 2_147_483_647) && positiveInteger(anchor, 1_000_000) && positiveInteger(head, 1_000_000)
}
type DraftSaveResult =
  | { status: "saved"; revision: number; savedAt: string }
  | { status: "conflict"; revision: number; current?: ConfirmedDraft }
  | { status: "unavailable" | "retry" | "signed-out" }

export type StoredDraft = {
  appearanceKey?: string
  positionKey?: string
  title: string
  organisation: string
  project: string
  governingLaw?: string | null
  letterhead?: RevisionLetterhead | null
  reviewDates?: ReviewDates
  briefRole?: string | null
  origin: string
  contractHref: string
  actorId: string
  tabs: ContractTabScope
  projectHref: string
  projectSearchHref?: string
  versionsHref: string
  negotiationHref?: string
  dealHref?: string
  variableSources?: TextVariableSources
  copySubstitutions?: TextVariable[]
  referencesHref?: string
  projectMap?: { id: string; href: string; data: string }
  menu?: WorkspaceMenuContent
  menuHidden?: boolean
  notesHref?: string
  rationaleHref?: string
  proposalsHref?: string
  chatHref?: string
  onlineResearch?: boolean
  agentTarget?: Pick<import("./model-chat.ts").ModelChatOptions, "organisationId" | "projectId" | "contractId">
  modelChat?: import("./model-chat.ts").ModelChatOptions
  draftingGuidance?: DraftingGuidance
  initialExperience?: import("./company-experience").CompanyExperienceProps["initial"]
  decideScenario?: import("./semantic-scenario").DecideScenario
  reviewScenario?: import("./semantic-scenario").ReviewScenario
  generateScenario?: import("./custom-scenario").GenerateScenario
  manageExperience?: import("./company-experience").ManageExperience
  loadScenarioBasis?: import("./scenarios").LoadScenarioBasis
  contractTests?: import("./contract-tests").RunContractTest
  extractMemory?: import("./memory-extraction").ExtractMemory
  integrityStarter?: IntegrityStarter
  revision: number
  savedAt: string
  fixed: boolean
  linkedClause?: ClauseId
  quoteAnnotation?: ClauseNoteRange
  noteAnnotation?: ClauseNoteRange & { reason: NoteReason; href: string }
  markerAnnotation?: UnfilledMarker
  referenceAnnotation?: ClauseId
  canEdit: boolean
  canExport: boolean
  paginatedPreview?: boolean
  save?: (input: DraftSave) => Promise<DraftSaveResult>
}
