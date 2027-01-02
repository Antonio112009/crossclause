// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { ProposalScope } from "./proposal-impact"
import { useClauseDrag } from "./use-clause-drag"
import { ClauseMoveReview, type PendingMove } from "./clause-move-review"
import { changedMoveReferences } from "@/lib/clause-move"
import { changeClauseDepth, clauseOutline, moveClauseBranch } from "@/lib/clause-hierarchy"
import { openWorkspaceDraftingQuestions } from "@/lib/drafting-questions"
import {
  useEffect, useEffectEvent, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type KeyboardEvent, type MouseEvent, type SyntheticEvent,
} from "react"
import { useTranslations } from "next-intl"
import { flushSync } from "react-dom"
import { useRouter } from "next/navigation"
import { EditorContent, useEditor, type Editor } from "@tiptap/react"
import {
  ArrowDown, ArrowLeft, ArrowUp, Check, ChevronRight, CircleAlert, Download, FileSearch, FileText, Link2, MessagesSquare,
  Columns2, IndentDecrease, IndentIncrease, ListTree, MessageSquare, MessageSquareOff, Moon, Network, PanelRight, Pencil, Plus, Printer, Sun, X,
} from "lucide-react"
import { Button } from "@/components/ui/button"
import { SnapshotDialog } from "@/components/snapshot-dialog"
import { EditorSwitcher } from "./editor-switcher"
import { EditorOverview } from "./editor-overview"
import { editorActions } from "./editor-actions"
import { ContractTabs, useContractTabs } from "@/components/contract-tabs"
import { rememberTabView, takeTabView } from "@/lib/contract-tab-view"
import { OrganisationSwitch } from "@/components/organisation-switch"
import { HomeLink } from "@/components/brand"
import { HomePopover } from "@/components/home-popover"
import { AgentAlerts, useWorkspaceMenu, WorkspaceMenu, WorkspaceMenuToggle } from "@/components/workspace-menu"
import { ContractShare } from "@/components/contract-share"
import { ContractFileMenu } from "@/components/contract-file-menu"
import { ContractCommands } from "@/components/contract-commands"
import { ClauseLinkDialog } from "@/components/clause-link-dialog"
import { DependentWordingList } from "@/components/dependent-wording"
import { DependentWordingOverlay } from "@/components/dependent-wording-overlay"
import { closeHistory } from "@tiptap/pm/history"
import { RecentClauseRationale } from "@/components/recent-clause-rationale"
import { ContractReferenceOverlay, markPassage, showContractReferences } from "@/components/contract-reference-overlay"
import { IncomingContractReferences, OutgoingContractReferences } from "@/components/contract-reference-lists"
import { useContractReferences } from "@/components/use-contract-references"
import { needsReview, referenceVariable, renumberedIncoming, reviewedWording, storedReferences, type OutgoingReference } from "@/lib/contract-references"
import { ClauseImpact } from "@/components/clause-impact"
import { ClauseOrigins } from "@/components/clause-origins"
import { DraftConflict } from "@/components/draft-conflict"
import dynamic from "next/dynamic"
import { ContractPreview } from "@/components/contract-preview"
import { CopySubstitutionList } from "@/components/copy-substitution-list"
import { DocumentChat, documentChatSource, type ChatPassage } from "@/components/document-chat"
import { SelectionActions } from "./selection-actions"
import type { SheetQuote, SheetResult } from "./chat-quotes"
import { ClauseLinkMap } from "@/components/clause-link-map"
import { ContractStructure } from "@/components/contract-structure"
import { ContractViewMenu, type ContractView } from "@/components/contract-view-menu"
import { DraftColleagues } from "@/components/draft-colleagues"
import { CompanyExperience } from "@/components/company-experience"
import { ScenarioChecks } from "@/components/scenario-checks"
import { ContractTests } from "@/components/contract-tests"
import { SavedDraftCheck } from "@/components/saved-draft-check"
import { DraftingQuestions } from "@/components/drafting-questions"
import { ContractToolbar } from "@/components/contract-toolbar"
import { InspectorPanel, InspectorTabs, type InspectorTab } from "@/components/inspector-tabs"
import { DraftCursorOverlays, showDraftCursors } from "@/components/draft-cursors"
import { SavedPassageHighlight, showSavedPassageHighlight } from "@/components/saved-passage-highlight"
import { unfilledMarkerRange } from "@/lib/draft-integrity"
import { unresolvedReferenceRange } from "@/lib/integrity-reference-evidence"
import { IdentityShell } from "@/components/identity-shell"
import { InspectorWidth, useInspectorWidth } from "@/components/inspector-width"
import { OpenClauseProposals } from "@/components/open-clause-proposals"
import { InspectorPassage } from "@/components/inspector-passage"
import { useDraftSave } from "@/components/use-draft-save"
import { useDraftEvents } from "@/components/use-draft-events"
import { reconcileDraft, sameDraft, withoutStaleVariableUpdates } from "@/lib/draft-merge"
import { contractLink, signInLocation } from "@/lib/contract-links"
import { useTargetLabel } from "@/components/use-target-label"
import { RemoveClauseControl } from "@/components/remove-clause-control"
import { clauseCodes } from "@/lib/clause-code"
import type { Dependency } from "@/lib/dependent-wording"
import { clauseImpact } from "@/lib/clause-impact"
import { numberedClauseMentions } from "@/lib/numbered-clause-mentions"
import { documentFootnotes } from "@/lib/document-footnotes"
import { draftTextVariables, pendingCopySubstitutions, type TextVariable } from "@/lib/text-variables"
import type { ConfirmedDraft, StoredDraft } from "@/lib/draft-save"
import { editorMenuCookie } from "@/lib/workspace-menu"
import { suggestTopic } from "@/lib/legal-research"
import {
  addClauseInEditor, clauseAt, clauseTitleLimit, clientDraftFromEditor, clauseStart, draftFromEditor, editorDocument, excerpt, extensions, isTarget,
  applyClauseMove, initialOrder, readDraft, referenceRelationship, referenceRelationships, renameClauseInEditor, replaceDraftInEditor, sample, sampleAgreement, storageKey, targetClause, targetTitle,
  isClauseId, type ClauseId, type OrderedDraft, type Target,
} from "@/lib/contract"

type ClauseForm = ({ kind: "add"; after: ClauseId } | { kind: "rename"; clause: ClauseId; heading: string }) & {
  cursor?: {
    position: number
    doc: Editor["state"]["doc"]
    outlineWasOpen: boolean
    outlineWasCollapsed: boolean
  }
}
type ExportState = "idle" | "preparing" | "started" | "failed"
type SaveState = "ready" | "saved" | "failed" | "recover"
type Hint = { edge: number; left: number; above: boolean } & (
  { target: Target; dependencies?: undefined } | { target?: undefined; dependencies: Dependency[] })
const shownLinks = 3
const editorExtensions = [...extensions, DraftCursorOverlays, SavedPassageHighlight, ContractReferenceOverlay, DependentWordingOverlay]

function isChatFragment(hash: string) {
  return hash === "#chat" || hash.startsWith("#chat?")
}

function referenceButton(event: SyntheticEvent) {
  return event.target instanceof Element
    ? event.target.closest<HTMLButtonElement>("button[data-reference]")
    : null
}

/** Passages can overlap, so one place in the text may depend on several clauses. */
function dependenciesAt(element: Element | null) {
  const dependencies: Dependency[] = []
  for (let span = element?.closest<HTMLElement>("[data-dependency]"); span; span = span.parentElement?.closest<HTMLElement>("[data-dependency]")) {
    const target = span.dataset.dependency
    if (isClauseId(target)) dependencies.unshift({ target, relationship: referenceRelationship(span.dataset.dependencyRelationship) })
  }
  return dependencies
}

function footnoteButton(event: SyntheticEvent) {
  return event.target instanceof Element
    ? event.target.closest<HTMLButtonElement>(".document-footnote button")
    : null
}

function scrollToClause(editor: Editor, scroller: HTMLDivElement | null, id: ClauseId) {
  const section = editor.view.dom.querySelector('[data-clause="' + id + '"]')
  if (scroller && section) {
    scroller.scrollTop += section.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 18
  }
}

function RestoreDraft({ children }: { children: (draft: OrderedDraft, recovered: boolean) => React.ReactNode }) {
  const t = useTranslations("contractEditor")
  const [restored, setRestored] = useState<{ draft: OrderedDraft; recovered: boolean } | null>(null)
  useEffect(() => {
    try {
      setRestored({ draft: readDraft(localStorage.getItem(storageKey)), recovered: false })
    } catch {
      setRestored({ draft: { order: initialOrder, clauses: sample }, recovered: true })
    }
  }, [])

  return restored ? children(restored.draft, restored.recovered) : <div className="loading" role="status">{t("opening")}</div>
}

export function ContractWorkspace(props: { initial?: OrderedDraft; stored?: StoredDraft }) {
  if (props.initial && props.stored) return <Workspace initial={props.initial} stored={props.stored} recovered={false} />
  return <RestoreDraft>{(draft, recovered) => <Workspace initial={draft} recovered={recovered} />}</RestoreDraft>
}

const DraftPageThumbnails = dynamic(() => import("@/components/draft-page-thumbnails").then(module => module.DraftPageThumbnails), {
  ssr: false,
})

function Workspace({ initial, recovered, stored }: { initial: OrderedDraft; recovered: boolean; stored?: StoredDraft }) {
  const router = useRouter()
  const t = useTranslations("outlineClause")
  const text = useTranslations("contractEditor")
  const linkText = useTranslations("clauseLink")
  const contractText = useTranslations("contractReferences")
  const targetLabel = useTargetLabel()
  const [pendingMove, setPendingMove] = useState<PendingMove>()
  const statusText = useTranslations("editorStatus")
  const pagesText = useTranslations("draftPages")
  const chatText = useTranslations("documentChat")
  const actionText = useTranslations("editorActions")
  const overviewTrigger = useRef<HTMLButtonElement>(null)
  const viewText = useTranslations("editorView")
  const appearance = useTranslations("editorAppearance")
  const inspectorText = useTranslations("editorInspector")
  const dealText = useTranslations("deal")
  const negotiationText = useTranslations("negotiation")
  const proposalText = useTranslations("clauseProposal")
  const copyReviewText = useTranslations("clientPreview.copyReview")
  const copyReviewDialog = useRef<HTMLDialogElement>(null)
  const copyReviewHeading = useId()
  const [docxReview, setDocxReview] = useState<{ draft: OrderedDraft; fields: TextVariable[] }>()
  const splitTrigger = useRef<HTMLButtonElement>(null)
  const mergeTrigger = useRef<HTMLButtonElement>(null)
  const dependencyTrigger = useRef<HTMLButtonElement>(null)
  const previewTrigger = useRef<HTMLButtonElement>(null)
  const [draft, setDraft] = useState(initial)
  const outline = useMemo(() => clauseOutline(draft), [draft])
  const initialCanWrite = stored?.canEdit ?? true
  const [reading, setReading] = useState(false)
  // Structure and the link map cover the sheet while the text view beneath keeps its place.
  const [cover, setCover] = useState<"structure" | "map" | null>(null)
  const mapFromChat = useRef(false)
  const [mapStart, setMapStart] = useState<{ clause: ClauseId; compare: boolean }>()
  const structure = cover === "structure"
  const mapped = cover === "map"
  const [darkAppearance, setDarkAppearance] = useState(false)
  const [darkSheet, setDarkSheet] = useState(false)
  const workspace = useRef<HTMLDivElement>(null)
  const appearanceKey = stored?.appearanceKey ?? "crossclause:editor-appearance:sample"
  const sheetPreferenceKey = appearanceKey + ":sheet"
  const inspectorPreferenceKey = appearanceKey + ":inspector"
  const inspectorId = useId()
  const outlineId = useId()
  const passageDescriptionId = useId()
  const [showCursors, setShowCursors] = useState(true)
  const live = useDraftEvents(stored && !stored.fixed ? `${stored.contractHref}/events?after=${stored.revision}&actor=${stored.actorId}` : undefined,
    initialCanWrite && (!reading || structure) ? "editing" : "viewing")
  const canWrite = initialCanWrite && live.canEdit !== false
  const chatAvailable = canWrite && live.status !== "unavailable"
  const chat = useMemo(() => stored?.chatHref && chatAvailable ? documentChatSource(stored.chatHref) : undefined,
    [chatAvailable, stored?.chatHref])
  const editable = canWrite && !reading && !cover
  const remote = useDraftSave(initial, draft, stored, canWrite)
  const chatOutline = useMemo(() => chat ? clauseOutline(remote.confirmed.draft) : undefined, [chat, remote.confirmed.draft])
  const { outgoing, incoming, status: referenceStatus, refresh: refreshReferences } =
    useContractReferences(stored?.referencesHref, remote.confirmed.revision)
  const [confirming, setConfirming] = useState<{ id: string; revision: number; wording: string }>()
  const [confirmFailed, setConfirmFailed] = useState<string>()
  const exportable = live.canExport ?? stored?.canExport ?? true
  const canBrowsePages = Boolean(stored?.paginatedPreview && exportable)
  const agreement = stored
    ? { title: stored.title, supplier: "", client: "", draftFilename: "contract-draft.docx" }
    : sampleAgreement
  const [saveState, setSaveState] = useState<SaveState>(recovered ? "recover" : "ready")
  const [active, setActive] = useState<ClauseId>(stored?.linkedClause ?? initial.order[0])
  const clauseTopic = useMemo(() => {
    if (!stored?.modelChat?.research || !chatOutline?.has(active)) return
    const clauses = remote.confirmed.draft.clauses
    return suggestTopic(excerpt(clauses[active], chatOutline)) ?? suggestTopic(targetTitle(active, clauses))
  }, [active, chatOutline, remote.confirmed.draft, stored?.modelChat?.research])
  const [positionReady, setPositionReady] = useState(false)
  const [linkedQuestion, setLinkedQuestion] = useState<string>()
  const positionKey = stored?.positionKey
  const [trail, setTrail] = useState<Target[]>([])
  const [documentReference, setDocumentReference] = useState<HTMLButtonElement | null>(null)
  const [footnote, setFootnote] = useState<{ number: number; text: string } | null>(null)
  const [exportState, setExportState] = useState<ExportState>("idle")
  const [hint, setHint] = useState<Hint | null>(null)
  const [restoredValues, setRestoredValues] = useState<TextVariable[]>([])
  const currentValues = restoredValues.length ? draftTextVariables(draft) : undefined
  const unapplied = restoredValues.filter(field => currentValues?.get(field.id)?.value === field.value)
  const [inspectorVisible, setInspectorVisible] = useState(true)
  const [focusRequested, setFocusRequested] = useState(false)
  const [experienceNotice, setExperienceNotice] = useState<{ count: number; label: string }>()
  const [scenarioNotice, setScenarioNotice] = useState<{ count: number; label: string }>()
  const [testNotice, setTestNotice] = useState<{ count: number; label: string }>()
  const [memoryRevision, setMemoryRevision] = useState(0)
  const notices = [scenarioNotice, experienceNotice, testNotice].filter(item => item !== undefined)
  const checksNotice = notices.length ? {
    count: notices.reduce((total, item) => total + item.count, 0),
    label: notices.map(item => item.label).join(", "),
  } : undefined
  const [mobileInspector, setMobileInspector] = useState(false)
  const [chosenTab, setChosenTab] = useState<InspectorTab>("clause")
  const [expandedLinks, setExpandedLinks] = useState<ClauseId>()
  const [chatOpened, setChatOpened] = useState(false)
  const [sheetQuote, setSheetQuote] = useState<SheetQuote>()
  const focusQuestion = useRef<HTMLTextAreaElement>(null)
  const [wideOutline, setWideOutline] = useState(false)
  const [wideInspector, setWideInspector] = useState(false)
  useEffect(() => {
    const outlineMedia = window.matchMedia("(min-width: 681px)")
    const inspectorMedia = window.matchMedia("(min-width: 1050px)")
    function syncPanes() {
      setWideOutline(outlineMedia.matches)
      setWideInspector(inspectorMedia.matches)
    }
    syncPanes()
    outlineMedia.addEventListener("change", syncPanes)
    inspectorMedia.addEventListener("change", syncPanes)
    return () => {
      outlineMedia.removeEventListener("change", syncPanes)
      inspectorMedia.removeEventListener("change", syncPanes)
    }
  }, [])
  const [outlineVisible, setOutlineVisible] = useState(false)
  const [navigationTab, setNavigationTab] = useState<"outline" | "pages">("outline")
  const [pagesOpened, setPagesOpened] = useState(false)
  const showingPages = canBrowsePages && navigationTab === "pages"
  const [outlineCollapsed, setOutlineCollapsed] = useState(false)
  const [outlineFocus, setOutlineFocus] = useState<ClauseId | null>(null)
  const [clauseForm, setClauseForm] = useState<ClauseForm | null>(null)
  const [clauseTitleError, setClauseTitleError] = useState<string | null>(null)
  const addControl = useRef<HTMLButtonElement>(null)
  const renameControl = useRef<HTMLButtonElement>(null)
  const inspectorToggle = useRef<HTMLButtonElement>(null)
  const desktopOutlineToggle = useRef<HTMLButtonElement>(null)
  const outlineControl = useRef<HTMLButtonElement>(null)
  const viewTrigger = useRef<HTMLButtonElement>(null)
  const writePanes = useRef({ outline: false, inspector: true, overlay: false })
  const structureSelection = useRef<Pick<Editor["state"], "doc" | "selection"> | null>(null)
  const layoutAnchor = useRef<{ position: number; offset: number; restoreFocus: boolean } | null>(null)
  const latest = useRef(initial)
  const source = useRef<HTMLElement | null>(null)
  const canvas = useRef<HTMLDivElement>(null)
  const inspector = useRef<HTMLElement>(null)
  const inspectorClose = useRef<HTMLButtonElement>(null)
  const heading = useRef<HTMLHeadingElement>(null)
  const inspectorScroll = useRef<number[]>([])
  const tabScroll = useRef<Partial<Record<InspectorTab, number>>>({})
  const pendingScroll = useRef(0)
  const viewed = trail.at(-1)
  const inspecting = Boolean(viewed || footnote)
  const inspectorTabs: InspectorTab[] = ["clause",
    ...canWrite && stored?.draftingGuidance ? ["questions" as const] : [],
    ...canWrite && stored ? ["checks" as const] : [], ...chat ? ["chat" as const] : []]
  const tab = inspectorTabs.includes(chosenTab) ? chosenTab : "clause"
  const shownTab = inspecting ? "clause" : tab
  const inspectorOpen = wideInspector && !reading ? inspectorVisible : mobileInspector
  // Inspecting a reference replaces the visible tools temporarily. The underlying tab stays put.
  const canFocusChat = Boolean(chat && wideInspector && editable && inspectorVisible && tab === "chat")
  const chatFocus = focusRequested && canFocusChat
  const hideOutline = chatFocus || outlineCollapsed
  const inspectorSize = useInspectorWidth(inspectorPreferenceKey, chatFocus, tab === "chat")
  useLayoutEffect(() => {
    if (!focusRequested || canFocusChat || (mapped && mapFromChat.current)) return
    setFocusRequested(false)
    if (!wideInspector && editable && tab === "chat" && inspectorVisible) setMobileInspector(true)
  }, [canFocusChat, focusRequested, wideInspector, editable, tab, inspectorVisible, mapped])
  const editor = useEditor({
    content: editorDocument(initial),
    extensions: editorExtensions,
    immediatelyRender: false,
    editable,
    editorProps: { attributes: { "aria-label": text("agreementText"), role: "textbox", "aria-multiline": "true" } },
    onUpdate: ({ editor }) => {
      latest.current = draftFromEditor(editor.state.doc)
      setDraft(latest.current)
      if (stored) remote.edited(latest.current)
      else save(latest.current)
    },
    onSelectionUpdate: ({ editor }) => syncOutline(editor),
    onFocus: ({ editor }) => syncOutline(editor),
  })

  useEffect(() => {
    if (editor && editor.isEditable !== editable) editor.setEditable(editable, false)
  }, [editor, editable])

  useEffect(() => {
    try {
      setDarkAppearance(localStorage.getItem(appearanceKey) === "dark")
      setDarkSheet(localStorage.getItem(sheetPreferenceKey) === "dark")
      setInspectorVisible(localStorage.getItem(inspectorPreferenceKey) !== "hidden")
    } catch {
      setDarkAppearance(false)
      setDarkSheet(false)
      setInspectorVisible(true)
    }
  }, [appearanceKey, inspectorPreferenceKey, sheetPreferenceKey])

  function toggleAppearance() {
    const next = !darkAppearance
    setDarkAppearance(next)
    try {
      localStorage.setItem(appearanceKey, next ? "dark" : "light")
    } catch {
      // The current editor can still use the chosen appearance.
    }
  }

  function changeSheet(dark: boolean) {
    setDarkSheet(dark)
    try {
      localStorage.setItem(sheetPreferenceKey, dark ? "dark" : "light")
    } catch {
      // Keep the new setting for this session when browser storage is unavailable.
    }
  }

  function syncOutline(editor: Editor) {
    const id = clauseAt(editor.state.selection.$head)
    if (id) setActive(id)
  }

  function rememberLayoutAnchor(restoreFocus: boolean) {
    const scroller = canvas.current
    if (!editor || !scroller || scroller.inert) return
    const bounds = scroller.getBoundingClientRect()
    const text = editor.view.dom.getBoundingClientRect()
    const head = editor.state.selection.head
    const caret = editor.view.coordsAtPos(head)
    const visible = caret.top >= bounds.top && caret.bottom <= bounds.bottom
    const position = visible ? head : editor.view.posAtCoords({
      left: text.left + 2, top: Math.max(bounds.top, text.top) + 2,
    })?.pos ?? head
    layoutAnchor.current = { position, offset: editor.view.coordsAtPos(position).top - bounds.top, restoreFocus }
  }

  function changeChatFocus(next: boolean) {
    if (chatFocus === next) return
    rememberLayoutAnchor(false)
    if (next) menu.setOpen(false)
    setHint(null)
    setFocusRequested(next)
  }

  function changeReadingMode(next: boolean) {
    if (!editor || !canWrite || reading === next) return
    rememberLayoutAnchor(!next)
    if (next) writePanes.current = { outline: outlineVisible, inspector: inspectorVisible, overlay: mobileInspector }
    setOutlineVisible(next ? false : writePanes.current.outline)
    setMobileInspector(next ? false : writePanes.current.overlay)
    if (!next) setInspectorVisible(writePanes.current.inspector)
    setHint(null)
    editor.setEditable(!next, false)
    setReading(next)
  }

  function changeDocumentView(next: ContractView) {
    if (!editor) return
    if (next === "map") {
      openLinkMap(active)
      return
    }
    if (next === "structure") {
      if (!cover) structureSelection.current = { doc: editor.state.doc, selection: editor.state.selection }
      setHint(null)
      setCover("structure")
      return
    }
    const nextReading = next === "read"
    const resumeChat = mapped && mapFromChat.current && tab === "chat" && next === "write"
    if (resumeChat) setMobileInspector(true)
    mapFromChat.current = false
    if (cover && next === "write") requestAnimationFrame(() => {
      if (resumeChat) {
        const input = inspector.current?.querySelector<HTMLElement>(".chat-compose-area textarea:enabled")
        const fallback = inspector.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')
        ;(input ?? fallback)?.focus({ preventScroll: true })
      } else if (!editor.isDestroyed) editor.view.focus()
    })
    setCover(null)
    changeReadingMode(nextReading)
  }

  function openLinkMap(clause: ClauseId, origin: "editor" | "chat" | "compare" = "editor") {
    if (!editor || mapped) return
    mapFromChat.current = origin !== "editor"
    if (!cover) structureSelection.current = { doc: editor.state.doc, selection: editor.state.selection }
    if (viewed || footnote) closeInspector()
    if (clauseForm) {
      setClauseForm(null)
      setClauseTitleError(null)
    }
    setHint(null)
    setOutlineVisible(false)
    setMobileInspector(false)
    setMapStart({ clause, compare: origin === "compare" })
    setCover("map")
  }

  useLayoutEffect(() => {
    if (!cover && editor && structureSelection.current) {
      const { doc, selection } = structureSelection.current
      structureSelection.current = null
      if (doc === editor.state.doc) {
        if (!selection.eq(editor.state.selection)) editor.view.dispatch(editor.state.tr.setSelection(selection))
        if (!editable) {
          // Chromium clears the DOM range while the canvas is inert. Restore it before the editor reads it again.
          const anchor = editor.view.domAtPos(selection.anchor)
          const head = editor.view.domAtPos(selection.head)
          window.getSelection()?.setBaseAndExtent(anchor.node, anchor.offset, head.node, head.offset)
        }
      }
    }
    const anchor = layoutAnchor.current
    const scroller = canvas.current
    if (!anchor || !scroller || !editor) return
    layoutAnchor.current = null
    if (anchor.restoreFocus) editor.view.focus()
    const position = Math.min(anchor.position, editor.state.doc.content.size)
    const top = editor.view.coordsAtPos(position).top - scroller.getBoundingClientRect().top
    scroller.scrollTop += top - anchor.offset
  }, [editor, editable, reading, outlineCollapsed, cover, chatFocus])

  function applyConflictResolution(next: OrderedDraft, focus = true) {
    if (!editor) return
    replaceDraftInEditor(editor, next)
    latest.current = next
    setDraft(next)
    remote.resolve(next)
    if (canWrite && stored?.draftingGuidance) router.refresh()
    if (focus && editable) editor.view.focus()
  }

  useEffect(() => {
    if (!editor || !remote.conflict) return
    const { draft: mine, restored } = withoutStaleVariableUpdates(remote.confirmed.draft, latest.current, remote.conflict.draft)
    if (restored.length) setRestoredValues(restored)
    const plan = reconcileDraft(remote.confirmed.draft, mine, remote.conflict.draft, { clauses: {} })
    if (plan.draft) applyConflictResolution(plan.draft, false)
    else if (restored.length) {
      replaceDraftInEditor(editor, mine)
      latest.current = mine
      setDraft(mine)
      remote.edited(mine)
    }
  }, [editor, draft, remote.conflict, remote.confirmed.draft])

  function followRevision(next: ConfirmedDraft) {
    if (!editor || editor.isDestroyed || live.status === "unavailable" || !remote.follow(next)) return
    const textChanged = !sameDraft(latest.current, next.draft)
    if (textChanged) replaceDraftInEditor(editor, next.draft)
    // A brief edit may arrive on its own or be hidden by a later text revision.
    // Recompute private prompts on the server, outside the shared event stream.
    const skipped = next.revision > remote.confirmed.revision + 1
    if (canWrite && stored?.draftingGuidance && (!textChanged || skipped)) router.refresh()
    latest.current = next.draft
    setDraft(next.draft)
  }

  useEffect(() => {
    if (live.incoming) followRevision(live.incoming)
  }, [editor, live.incoming, live.status, remote.confirmed.revision, remote.status, canWrite, stored?.draftingGuidance, router])

  useEffect(() => {
    if (!editor || !stored?.canEdit || stored.fixed || live.status !== "connected") return
    let timer: number | undefined
    function scheduleCursor() {
      window.clearTimeout(timer)
      timer = window.setTimeout(() => {
        const active = editor?.isFocused && editable && remote.status === "saved"
        const selection = editor?.state.selection
        live.publishCursor(active && selection ? {
          revision: remote.confirmed.revision, anchor: selection.anchor, head: selection.head,
        } : null)
      }, 180)
    }

    scheduleCursor()
    editor.on("selectionUpdate", scheduleCursor).on("focus", scheduleCursor).on("blur", scheduleCursor)
    return () => {
      window.clearTimeout(timer)
      editor.off("selectionUpdate", scheduleCursor).off("focus", scheduleCursor).off("blur", scheduleCursor)
    }
  }, [editor, editable, live.publishCursor, live.status, remote.confirmed.revision, remote.status, stored?.canEdit, stored?.fixed])

  const positions = useMemo(() => {
    if (!editor || remote.status !== "saved") return []
    const document = editor.state.doc
    return live.colleagues.flatMap(participant => {
      const { cursor } = participant
      if (!cursor || cursor.revision !== remote.confirmed.revision ||
        Math.max(cursor.anchor, cursor.head) > document.content.size) return []
      const head = document.resolve(cursor.head)
      if (!head.parent.inlineContent || !document.resolve(cursor.anchor).parent.inlineContent) return []
      const id = clauseAt(head)
      const clause = id ? outline.get(id)?.number : undefined
      return clause ? [{ participant, cursor, clause }] : []
    })
  }, [outline, editor, live.colleagues, remote.confirmed.revision, remote.status])

  useEffect(() => {
    if (editor) showDraftCursors(editor, showCursors ? positions : [])
  }, [editor, positions, showCursors])

  const unsaved = stored ? remote.status !== "saved" && live.status !== "unavailable" : saveState === "failed"
  const unsavedNow = useRef(unsaved)

  const outgoingById = useMemo(() => new Map(outgoing.map(reference => [reference.id, reference])), [outgoing])
  const knownReferences = useMemo(() => new Set(outgoingById.keys()), [outgoingById])
  useEffect(() => {
    if (!editor) return
    const wordings = new Map(draft.order.flatMap(id => [...storedReferences(draft.clauses[id], knownReferences)]))
    showContractReferences(editor, new Map([...wordings].map(([id, wording]) => {
      const reference = outgoingById.get(id)!
      return [id, needsReview(reference, wording)
        ? { current: reviewedWording(reference, wording), label: contractText("reviewLabel") } : {}]
    })))
  }, [contractText, draft, editor, knownReferences, outgoingById])

  // The server clears a mark only when the saved draft holds the confirmed wording.
  useEffect(() => {
    if (!confirming || unsaved || !stored?.referencesHref) return
    let current = true
    fetch(stored.referencesHref, {
      method: "POST", redirect: "error", headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "confirm", ...confirming }),
    }).then(response => response.ok, () => false).then(async saved => {
      await refreshReferences()
      if (!current) return
      setConfirmFailed(saved ? undefined : confirming.id)
      setConfirming(undefined)
    })
    return () => { current = false }
  }, [confirming, refreshReferences, stored?.referencesHref, unsaved])
  unsavedNow.current = unsaved
  const [closed, setClosed] = useState(false)
  useEffect(() => {
    if (live.status === "signed-out" && !unsavedNow.current) setClosed(true)
    else if (closed && live.status === "connected") window.location.reload()
  }, [closed, live.status])
  const resumeSave = useRef<(() => void) | undefined>(undefined)
  resumeSave.current = remote.status === "signed-out" ? remote.repeat : undefined
  useEffect(() => {
    if (live.status === "connected") resumeSave.current?.()
  }, [live.status])
  const menu = useWorkspaceMenu(stored?.menuHidden ?? false, editorMenuCookie)
  // Hiding the menu for chat must not change the user's usual menu cookie.
  const visibleMenu: typeof menu = chatFocus ? {
    ...menu, collapsed: true, open: false,
    collapse: () => {
      changeChatFocus(false)
      if (menu.collapsed) menu.collapse()
    },
    setOpen: open => {
      changeChatFocus(false)
      menu.setOpen(open)
    },
  } : menu
  const contractTabs = useContractTabs(stored?.tabs, stored?.projectHref, unsaved, () => {
    if (!editor || !stored || !positionReady || live.status === "unavailable") return
    rememberTabView(stored.tabs, {
      revision: remote.confirmed.revision, clause: active, caret: editor.state.selection.head,
      reading, collapsed: outlineCollapsed, inspector: inspectorVisible, panel: tab,
    })
  })
  useEffect(() => {
    if (!unsaved) return
    const warn = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener("beforeunload", warn)
    return () => window.removeEventListener("beforeunload", warn)
  }, [unsaved])

  const followChatLink = useEffectEvent(() => {
    if (chat && isChatFragment(window.location.hash)) openTab("chat")
  })
  useEffect(() => {
    const follow = () => followChatLink()
    window.addEventListener("hashchange", follow)
    return () => window.removeEventListener("hashchange", follow)
  }, [])

  useEffect(() => {
    if (!editor) return
    let target: ClauseId | undefined = stored?.linkedClause
    if (!target && positionKey) {
      try {
        const previous = localStorage.getItem(positionKey)
        if (isClauseId(previous)) target = previous
      } catch {
        // The editor can open at its default position without browser storage.
      }
    }
    const frame = requestAnimationFrame(() => {
      const previous = stored && takeTabView(stored.tabs, remote.confirmed.draft.order)
      const openChecks = stored?.contractTests && canWrite && window.location.hash === "#checks"
      const openChat = chat && isChatFragment(window.location.hash)
      // A question opens in a new tab. Never replace an in-progress decision on a later hash change.
      const question = stored?.draftingGuidance && canWrite && /^#questions\?id=([a-z0-9][a-z0-9-]{0,80})$/.exec(window.location.hash)?.[1]
      const view = stored?.linkedClause || openChecks || openChat || question ? undefined : previous
      if (question) {
        setLinkedQuestion(question)
        openTab("questions")
      }
      if (openChat) openTab("chat")
      if (openChecks) openTab("checks")
      if (view) {
        const panel = inspectorTabs.find(name => name === view.panel)
        // Restore the sheet width before measuring the caret in a long clause.
        flushSync(() => {
          if (panel) showTab(panel)
          setOutlineCollapsed(view.collapsed)
          setInspectorVisible(view.inspector)
          if (view.reading && canWrite) {
            writePanes.current = { outline: false, inspector: view.inspector, overlay: false }
            setReading(true)
          }
        })
        target = view.clause
      }
      const doc = editor.state.doc
      let position = target && clauseStart(doc, target)
      if (view && view.revision === remote.confirmed.revision && view.caret <= doc.content.size) {
        const caret = doc.resolve(view.caret)
        if (caret.parent.inlineContent && clauseAt(caret) === target) position = view.caret
      }
      if (target && typeof position === "number") {
        editor.commands.setTextSelection(position)
        setActive(target)
        scrollToClause(editor, canvas.current, target)
        if (view && canvas.current) {
          const bounds = canvas.current.getBoundingClientRect()
          const cursor = editor.view.coordsAtPos(position)
          if (cursor.bottom > bounds.bottom) canvas.current.scrollTop += cursor.top - bounds.top - 24
        }
        const selection = editor.state.doc.resolve(position)
        const passage = stored?.quoteAnnotation ?? stored?.noteAnnotation ??
          (stored?.markerAnnotation && unfilledMarkerRange(selection.node(1), stored.markerAnnotation)) ??
          (stored?.referenceAnnotation && unresolvedReferenceRange(selection.node(1), stored.referenceAnnotation))
        if (passage) {
          const start = selection.start(1)
          const { from, to } = passage
          const textPosition = start + from
          const kind = stored?.quoteAnnotation ? "quote" : stored?.referenceAnnotation ? "reference" : stored?.noteAnnotation ? "note" : "marker"
          showSavedPassageHighlight(editor, {
            from: textPosition, to: start + to, descriptionId: passageDescriptionId,
            kind,
          })
          const scroller = canvas.current
          if (scroller) {
            const reference = kind === "reference" ? editor.view.nodeDOM(textPosition) : null
            const text = reference instanceof HTMLElement ? reference.getBoundingClientRect() : editor.view.coordsAtPos(textPosition)
            scroller.scrollTop += text.top - scroller.getBoundingClientRect().top - 24
          }
        }
      }
      setPositionReady(true)
    })
    return () => cancelAnimationFrame(frame)
  }, [editor, passageDescriptionId, positionKey, stored?.linkedClause, stored?.quoteAnnotation, stored?.noteAnnotation, stored?.markerAnnotation, stored?.referenceAnnotation])

  useEffect(() => {
    if (!positionKey || !positionReady || live.status === "unavailable" || !remote.confirmed.draft.order.includes(active)) return
    try {
      localStorage.setItem(positionKey, active)
    } catch {
      // The selected clause still works when browser storage is unavailable.
    }
  }, [active, live.status, positionKey, positionReady, remote.confirmed.draft.order])

  // Another clause starts at its top. A tab, or the tools behind a closed inspection, return to their own position.
  useLayoutEffect(() => {
    tabScroll.current.clause = 0
    if (shownTab === "clause" && !inspecting && inspector.current) inspector.current.scrollTop = 0
  }, [active])
  useLayoutEffect(() => {
    if (!inspecting && inspector.current) inspector.current.scrollTop = tabScroll.current[tab] ?? 0
  }, [inspecting, tab])

  useEffect(() => {
    if (trail.length || footnote) {
      heading.current?.focus({ preventScroll: true })
      if (inspector.current) inspector.current.scrollTop = pendingScroll.current
    }
  }, [trail, footnote])

  function save(next: OrderedDraft) {
    try {
      localStorage.setItem(storageKey, JSON.stringify({ version: 3, ...next }))
      setSaveState("saved")
    } catch {
      setSaveState("failed")
    }
  }

  function reviewDocx() {
    if (!editor || exportState === "preparing") return
    const captured = draftFromEditor(editor.state.doc)
    const fields = pendingCopySubstitutions(captured, stored?.copySubstitutions ?? [])
    if (!fields.length) {
      void downloadDocx(captured)
      return
    }
    setDocxReview({ draft: captured, fields })
    copyReviewDialog.current?.showModal()
  }

  async function downloadDocx(snapshot?: OrderedDraft): Promise<boolean> {
    if (!editor || !exportable || exportState === "preparing") return false
    setExportState("preparing")
    try {
      const draft = clientDraftFromEditor(snapshot ?? draftFromEditor(editor.state.doc), agreement)
      const { revision, letterhead } = remote.confirmed
      const { writeDraftDocx } = await import("@/lib/docx")
      let logo
      if (stored && letterhead?.logoSha256) {
        const response = await fetch(stored.contractHref + "/preview?revision=" + revision + "&asset=logo")
        const width = Number(response.headers.get("X-Crossclause-Logo-Width"))
        const height = Number(response.headers.get("X-Crossclause-Logo-Height"))
        if (!response.ok || !width || !height) throw Error()
        logo = { data: new Uint8Array(await response.arrayBuffer()), width, height }
      }
      const file = await writeDraftDocx(draft, letterhead ?? undefined, logo)
      if (stored) {
        const permission = await fetch(stored.contractHref + "/preview?revision=" + revision, {
          method: "HEAD", cache: "no-store", redirect: "error",
          headers: { "X-Crossclause-Actor": stored.actorId },
        })
        if (!permission.ok) throw Error()
      }
      const url = URL.createObjectURL(file)
      const download = document.createElement("a")
      try {
        download.href = url
        download.download = agreement.draftFilename
        document.body.append(download)
        download.click()
        setExportState("started")
        return true
      } finally {
        download.remove()
        window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
      }
    } catch {
      setExportState("failed")
      return false
    }
  }

  function rememberTabScroll() {
    if (!inspecting) tabScroll.current[tab] = inspector.current?.scrollTop ?? 0
  }

  function focusControl(control: HTMLButtonElement | null) {
    // A phone hides the outline and panel buttons, so their place is the View menu.
    const visible = control?.getClientRects().length ? control : viewTrigger.current
    visible?.focus({ preventScroll: true })
  }

  function stopInspecting() {
    if (source.current) delete source.current.dataset.inspecting
    source.current = null
    setTrail([])
    setDocumentReference(null)
    setFootnote(null)
  }

  function showTab(next: InspectorTab) {
    rememberTabScroll()
    stopInspecting()
    if (next !== "chat") changeChatFocus(false)
    if (next === "chat") setChatOpened(true)
    setChosenTab(next)
  }

  function openTab(next: InspectorTab) {
    const origin = document.activeElement
    showTab(next)
    setInspectorVisible(true)
    setMobileInspector(true)
    setOutlineVisible(false)
    requestAnimationFrame(() => {
      // The author may already have moved to the divider or the composer.
      if (document.activeElement !== origin && document.activeElement !== document.body) return
      const selected = inspector.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')
      if (selected?.id === `${inspectorId}-${next}`) selected.focus({ preventScroll: true })
    })
  }

  function finishQuote(result: SheetResult) {
    if (!sheetQuote) return
    setSheetQuote(undefined)
    if (typeof result === "string" && result !== "start") return sheetQuote.report(result)
    if (sheetQuote.action === "quote") {
      sheetQuote.report()
      if (!wideInspector) return
    }
    showTab("chat")
    setInspectorVisible(true)
    if (sheetQuote.action !== "quote") {
      if (result !== "start") focusQuestion.current = result
      if (!wideInspector) {
        setMobileInspector(true)
        setOutlineVisible(false)
      }
    }
  }

  useLayoutEffect(() => {
    if (sheetQuote && (!chat || !editable)) setSheetQuote(undefined)
    if (!sheetQuote && focusQuestion.current) {
      focusQuestion.current.focus()
      focusQuestion.current = null
    }
  }, [sheetQuote, chat, editable])

  function openTarget(target: Target, origin?: HTMLElement, fromDocument = false) {
    rememberTabScroll()
    setHint(null)
    setFootnote(null)
    setInspectorVisible(true)
    setMobileInspector(true)
    setOutlineVisible(false)
    if (origin && (fromDocument || !trail.length)) {
      if (source.current) delete source.current.dataset.inspecting
      source.current = origin
      setDocumentReference(fromDocument && origin instanceof HTMLButtonElement ? origin : null)
      if (origin.dataset.reference) origin.dataset.inspecting = "true"
      inspectorScroll.current = []
      pendingScroll.current = 0
      setTrail([target])
      return
    }

    inspectorScroll.current.push(inspector.current?.scrollTop ?? 0)
    pendingScroll.current = 0
    const previous = trail.indexOf(target)
    if (previous < 0) setTrail([...trail, target])
    else {
      pendingScroll.current = inspectorScroll.current[previous] ?? 0
      inspectorScroll.current.length = previous
      setTrail(trail.slice(0, previous + 1))
    }
  }

  function closeInspector(keepOpen = false) {
    if (!inspecting && !keepOpen) changeChatFocus(false)
    setTrail([])
    setDocumentReference(null)
    setFootnote(null)
    setMobileInspector(keepOpen)
    const desktop = !reading && window.matchMedia("(min-width: 1050px)").matches
    if (desktop && !keepOpen && !trail.length && !footnote) setInspectorVisible(false)
    const origin = source.current
    source.current = null
    if (!origin) {
      const hides = !keepOpen && !(desktop && inspecting)
      if (hides && inspector.current?.contains(document.activeElement)) requestAnimationFrame(() => focusControl(inspectorToggle.current))
      return
    }
    delete origin.dataset.inspecting

    requestAnimationFrame(() => {
      const attribute = origin.dataset.impactTarget ? "data-impact-target" : "data-target"
      const card = origin.dataset.impactTarget ?? origin.dataset.target
      if (origin.isConnected && origin.getClientRects().length) {
        origin.focus({ preventScroll: true })
      } else if ((desktop || keepOpen) && isTarget(card)) {
        const restored = inspector.current?.querySelector<HTMLButtonElement>(`[${attribute}="${card}"]`)
        restored?.focus({ preventScroll: true })
      } else focusControl(inspectorToggle.current)
    })
  }

  function browseChatPassage(passage: ChatPassage, origin: HTMLButtonElement) {
    const current = passage.revision === remote.confirmed.revision && !unsaved && draft.order.includes(passage.clause)
    if (stored && (!current || passage.range)) {
      window.open(contractLink(stored.contractHref, { revision: passage.revision, clause: passage.clause, range: passage.range }), "_blank", "noopener,noreferrer")
      return
    }
    openTarget(passage.clause, origin)
  }

  function openFootnote(origin: HTMLButtonElement) {
    const marker = origin.closest<HTMLElement>("[data-footnote]")
    const number = Number(marker?.dataset.footnote)
    const text = marker?.dataset.footnoteText
    if (!Number.isInteger(number) || number < 1 || !text) return
    rememberTabScroll()
    if (source.current) delete source.current.dataset.inspecting
    source.current = origin
    origin.dataset.inspecting = "true"
    inspectorScroll.current = []
    pendingScroll.current = 0
    setHint(null)
    setTrail([])
    setFootnote({ number, text })
    setInspectorVisible(true)
    setMobileInspector(true)
    setOutlineVisible(false)
  }

  function back() {
    if (trail.length <= 1) {
      closeInspector(true)
      return
    }
    pendingScroll.current = inspectorScroll.current.pop() ?? 0
    setTrail(trail => trail.slice(0, -1))
  }

  function showHint(button: HTMLButtonElement | null) {
    const target = button?.dataset.reference
    if (!button || button.dataset.inspecting || !isTarget(target)) {
      setHint(null)
      return
    }
    placeHint(button.getBoundingClientRect(), { target })
  }

  function hoverHint(event: MouseEvent) {
    const button = referenceButton(event)
    const element = event.target instanceof Element ? event.target : null
    const dependencies = button || footnoteButton(event) ? [] : dependenciesAt(element)
    if (!dependencies.length) {
      showHint(button)
      return
    }
    // A passage can take several lines. The hint belongs beside the one under the pointer.
    const lines = [...element!.closest("[data-dependency]")!.getClientRects()]
    placeHint(lines.find(line => event.clientY >= line.top && event.clientY <= line.bottom) ?? lines[0], { dependencies })
  }

  function placeHint(box: DOMRect, content: { target: Target } | { dependencies: Dependency[] }) {
    const bounds = canvas.current?.getBoundingClientRect()
    if (bounds && (box.bottom <= bounds.top || box.top >= bounds.bottom)) {
      setHint(null)
      return
    }
    const above = window.innerHeight - box.bottom < 132
    setHint({
      ...content,
      above,
      edge: above ? window.innerHeight - box.top + 8 : box.bottom + 8,
      left: Math.max(12, Math.min(box.left, window.innerWidth - 304)),
    })
  }

  function openFromDocument(event: MouseEvent) {
    const note = footnoteButton(event)
    if (note) {
      event.preventDefault()
      openFootnote(note)
      return
    }
    const button = referenceButton(event)
    const target = button?.dataset.reference
    if (button && isTarget(target)) {
      event.preventDefault()
      openTarget(target, button, true)
      return
    }

    const linked = event.target instanceof Element
      ? event.target.closest<HTMLElement>("[data-contract-reference], [data-contract-current]") : null
    const link = linked?.dataset.contractReference ?? linked?.dataset.contractCurrent
    const clause = linked?.closest<HTMLElement>("[data-clause]")?.dataset.clause
    if (link && isClauseId(clause)) {
      event.preventDefault()
      openContractReference(link, clause)
      return
    }

    const paragraph = event.target instanceof Element ? event.target.closest(".clause-body p") : null
    if (editable && editor && paragraph && !paragraph.textContent && !event.shiftKey) {
      editor.commands.setTextSelection(editor.view.posAtDOM(paragraph, 0))
      editor.view.focus()
    }
  }

  function openContractReference(link: string, clause: ClauseId) {
    changeChatFocus(false)
    if (source.current) delete source.current.dataset.inspecting
    source.current = null
    setHint(null)
    setTrail([])
    setFootnote(null)
    setActive(clause)
    setChosenTab("clause")
    setExpandedLinks(clause)
    setInspectorVisible(true)
    setMobileInspector(true)
    setOutlineVisible(false)
    requestAnimationFrame(() => {
      const entry = inspector.current?.querySelector<HTMLElement>(`[data-contract-target="${CSS.escape(link)}"]`)
      entry?.focus({ preventScroll: true })
      entry?.scrollIntoView({ block: "center" })
    })
  }

  function selectClause(id: ClauseId) {
    if (!editor) return
    const position = clauseStart(editor.state.doc, id)
    if (position === undefined) return

    if (source.current) delete source.current.dataset.inspecting
    source.current = null
    setTrail([])
    setFootnote(null)
    setHint(null)
    setOutlineVisible(false)
    setMobileInspector(false)
    editor.commands.setTextSelection(position)
    setActive(id)
    const reveal = () => {
      if (editor.isDestroyed) return
      editor.view.focus()
      scrollToClause(editor, canvas.current, id)
    }
    if (cover) {
      structureSelection.current = null
      setCover(null)
      requestAnimationFrame(reveal)
    } else reveal()
  }

  function navigateOutline(event: KeyboardEvent<HTMLDivElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>(".outline-item"))
    const selected = event.target instanceof HTMLButtonElement ? buttons.indexOf(event.target) : -1
    if (selected < 0) return
    let next = selected
    switch (event.key) {
      case "ArrowUp": next--; break
      case "ArrowDown": next++; break
      case "Home": next = 0; break
      case "End": next = buttons.length - 1; break
      default: return
    }
    event.preventDefault()
    buttons[Math.max(0, Math.min(next, buttons.length - 1))]?.focus()
  }

  function reorder(direction: -1 | 1, changeDepth = false) {
    moveInStructure(active, direction, changeDepth)
  }

  function moveInStructure(id: ClauseId, direction: -1 | 1, changeDepth = false) {
    if (!editor || !canWrite || pendingMove) return
    const original = draftFromEditor(editor.state.doc)
    const proposed = (changeDepth ? changeClauseDepth : moveClauseBranch)(original, id, direction)
    if (proposed) requestMove(id, original, proposed)
  }

  function confirmReference(reference: OutgoingReference & { available: true }, wording: string) {
    const field = referenceVariable(reference.id, wording)
    if (!editor || !canWrite || !field) return
    const transaction = closeHistory(editor.state.tr)
    editor.state.doc.descendants((node, position) => {
      if (node.type.name === "textVariable" && node.attrs.id === field.id && node.attrs.value !== field.value) {
        transaction.setNodeMarkup(position, undefined, field)
      }
    })
    if (transaction.docChanged) editor.view.dispatch(transaction)
    setConfirmFailed(undefined)
    setConfirming({ id: field.id, revision: reference.revision, wording: field.value })
  }

  function passageMark(marked: { clause: ClauseId } | { link: string }) {
    const show = () => { if (editor) markPassage(editor, marked) }
    const hide = () => { if (editor) markPassage(editor, null) }
    return { onMouseEnter: show, onFocus: show, onMouseLeave: hide, onBlur: hide }
  }

  function requestMove(id: ClauseId, original: OrderedDraft, proposed: OrderedDraft) {
    if (!editor || !canWrite || pendingMove) return
    const changes = changedMoveReferences(original, proposed)
    const affectedContracts = renumberedIncoming(incoming, clauseOutline(original), clauseOutline(proposed))
    const unchecked = referenceStatus === "failed"
    const move = { id, original, proposed, source: editor.state.doc, changes, incoming: affectedContracts, unchecked }
    if (changes.length || affectedContracts.length || unchecked) setPendingMove(move)
    else confirmMove(move)
  }

  function confirmMove(move: PendingMove) {
    if (!editor || !canWrite || !applyClauseMove(editor, move.id, move.source, move.proposed)) return
    setPendingMove(undefined)
    if (source.current) delete source.current.dataset.inspecting
    source.current = null
    setTrail([])
    setFootnote(null)
    setActive(move.id)
    setHint(null)
    if (!structure) {
      setOutlineVisible(false)
      setMobileInspector(false)
    }
    requestAnimationFrame(() => {
      if (editor.isDestroyed) return
      if (structure) {
        canvas.current?.parentElement?.querySelector<HTMLButtonElement>('.structure-clause[aria-current="location"]')?.focus()
      } else {
        editor.view.focus()
        scrollToClause(editor, canvas.current, move.id)
      }
    })
  }

  function submitClauseTitle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editor || !clauseForm || !editable) return
    const title = String(new FormData(event.currentTarget).get("clause-title") ?? "")
    const error = t("titleRequired")
    if (clauseForm.kind === "rename") {
      const { clause, heading } = clauseForm
      if (!draft.clauses[clause] || targetTitle(clause, draft.clauses) !== heading) {
        setClauseTitleError(t("renameStale"))
        return
      }
      if (!renameClauseInEditor(editor, clause, title)) {
        setClauseTitleError(error)
        return
      }
      setClauseForm(null)
      setClauseTitleError(null)
      setOutlineVisible(false)
      editor.view.focus()
      restoreCollapsedOutline(clauseForm.cursor?.outlineWasCollapsed)
      return
    }
    if (clauseStart(editor.state.doc, clauseForm.after) === undefined) {
      setClauseTitleError(t("sourceMissing"))
      return
    }
    const id = `clause-${crypto.randomUUID()}` as const
    if (!addClauseInEditor(editor, clauseForm.after, id, title)) {
      setClauseTitleError(error)
      return
    }
    setClauseForm(null)
    setClauseTitleError(null)
    selectClause(id)
    restoreCollapsedOutline(clauseForm.cursor?.outlineWasCollapsed)
  }

  function showClauseForm(next: ClauseForm) {
    if (clauseForm?.kind === next.kind) {
      cancelClause()
      return
    }
    setClauseTitleError(null)
    setClauseForm(next)
  }

  function openClauseFormAtCursor(position: number, kind: ClauseForm["kind"]) {
    if (!editor || !editable) return
    const doc = editor.state.doc
    const clause = clauseAt(doc.resolve(position))
    if (!clause) return
    changeChatFocus(false)
    const cursor = { position, doc, outlineWasOpen: outlineVisible, outlineWasCollapsed: outlineCollapsed }
    setClauseTitleError(null)
    setClauseForm(kind === "add" ? { kind, after: clause, cursor }
      : { kind, clause, heading: targetTitle(clause, latest.current.clauses), cursor })
    setMobileInspector(false)
    setNavigationTab("outline")
    setOutlineVisible(true)
    if (outlineCollapsed) {
      rememberLayoutAnchor(false)
      setOutlineCollapsed(false)
    }
  }

  function restoreCollapsedOutline(wasCollapsed?: boolean) {
    if (!wasCollapsed) return
    rememberLayoutAnchor(false)
    setOutlineCollapsed(true)
  }

  function cancelClause() {
    setClauseForm(null)
    setClauseTitleError(null)
    const cursor = clauseForm?.cursor
    if (cursor && editor) {
      setOutlineVisible(cursor.outlineWasOpen)
      if (editor.state.doc.eq(cursor.doc)) editor.commands.setTextSelection(cursor.position)
      editor.view.focus()
      restoreCollapsedOutline(cursor.outlineWasCollapsed)
      return
    }
    const control = clauseForm?.kind === "rename" ? renameControl : addControl
    control.current?.focus()
  }

  const context = viewed ? targetClause(viewed) : active
  const contextBody = draft.clauses[context]
  const affected = useMemo(() => clauseImpact(draft, context), [draft, context])
  const possibleTargets = useMemo(() => numberedClauseMentions(draft, context), [draft, context])
  const footnotes = useMemo(() => documentFootnotes(draft), [draft])
  // An entry can leave the inspector without losing the pointer or focus first.
  useEffect(() => { if (editor) markPassage(editor, null) }, [context, cover, editor])
  const related = contextBody ? [...referenceRelationships(contextBody)].filter(([target]) => target !== viewed) : []
  const contextTitle = targetTitle(context, draft.clauses)
  const relatedContracts = contextBody ? [...storedReferences(contextBody, knownReferences)]
    .map(([id, wording]) => ({ reference: outgoingById.get(id)!, wording })) : []
  // Links that need the editor's attention stay in view whatever their place in the list.
  const allLinks = expandedLinks === context
  const shownRelated = related.filter(([target], index) => allLinks || index < shownLinks || !draft.clauses[targetClause(target)])
  const shownContracts = relatedContracts.filter(({ reference, wording }, index) =>
    allLinks || related.length + index < shownLinks || !reference.available || needsReview(reference, wording))
  const hiddenLinks = related.length + relatedContracts.length - shownRelated.length - shownContracts.length
  const incomingHere = incoming.filter(reference => reference.clause === context)
  const incomingRemoved = incoming.filter(reference => !draft.clauses[reference.clause])
  const codes = useMemo(() => clauseCodes(draft.order), [draft.order])
  const clauseIdentity = contextBody && <p className="clause-identity">
    <span>{text("clauseCode")} <span className="clause-code">{codes.get(context)}</span></span>
    <Button className="text-primary" size="sm" variant="outline" disabled={!editor} onClick={() => openLinkMap(context)}
      aria-label={text("showOnMap")} title={text("showOnMap")}>
      <Network data-icon="inline-start" aria-hidden="true" />{viewText("map")}
    </Button>
  </p>
  const impact = !footnote && contextBody && <ClauseImpact affected={affected} draft={draft} target={context} inspect={openTarget}
              title={stored && agreement.title} incoming={incomingHere} mark={clause => passageMark({ clause })} />
  const notesHref = stored?.notesHref ? contractLink(stored.notesHref, {
    clause: remote.confirmed.draft.order.includes(active) ? active : undefined,
  }) : undefined
  const proposalsHref = !unsaved && stored?.proposalsHref && remote.confirmed.draft.clauses[context]
    ? contractLink(stored.proposalsHref, { clause: context, revision: stored.fixed ? stored.revision : undefined }) : undefined
  const activeIndex = draft.order.indexOf(active)
  const activePlacement = outline.get(active)
  const outlineTabStop = outlineFocus && draft.clauses[outlineFocus] ? outlineFocus : draft.order[Math.max(activeIndex, 0)]
  const hintedBody = hint?.target ? draft.clauses[targetClause(hint.target)] : undefined
  const localLabel = {
    ready: statusText("local"), saved: statusText("localSaved"), failed: statusText("failed"), recover: statusText("sample"),
  }[saveState]
  const reconnecting = live.status === "reconnecting"
  const remoteLabel = {
    saved: reconnecting ? statusText("reconnect")
      : stored?.fixed ? statusText("fixed", { number: stored.revision }) : canWrite ? statusText("saved") : statusText("read"),
    pending: statusText(canWrite ? "pending" : "pendingRead"),
    saving: statusText("saving"),
    retry: statusText("failed"),
    conflict: statusText("conflict"),
    "signed-out": statusText("signedOut"),
    unavailable: statusText("unavailable"),
  }[remote.status]
  const guidance = stored?.draftingGuidance
  const { execution, assessment } = remote.confirmed.reviewDates ?? {}
  const questions = useMemo(() => {
    if (!canWrite || live.status !== "connected" || live.canEdit !== true || !guidance?.actions) return undefined
    return openWorkspaceDraftingQuestions(guidance.questions, guidance.decisions).length
  }, [canWrite, live.canEdit, live.status, guidance])
  const currentClause = activePlacement && statusText("clause", {
    number: String(activePlacement.number), title: targetTitle(active, draft.clauses),
  })
  const displayQuestions = questions === undefined ? undefined : statusText("questions", { count: questions })
  const connectedLocations = useMemo(() => new Map(positions.map(({ participant, clause }) => [participant.id, clause])), [positions])
  const lastSaved = stored && canWrite && remote.confirmed.savedAt
  const confirmTime = lastSaved && <time dateTime={lastSaved} className="saved-at" title={lastSaved}>
    {lastSaved.slice(11, 16)} UTC
  </time>
  const saveError = stored
    ? remote.status === "retry" || remote.status === "conflict" || remote.status === "signed-out" || remote.status === "unavailable"
    : saveState === "failed" || saveState === "recover"

  const drag = useClauseDrag(editor, editable && !pendingMove, requestMove)
  if (live.status === "unavailable") return <IdentityShell>
    <section className="identity-card">
      <h1>{text("unavailable")}</h1>
      <p>{text("accessEnded")}</p>
      <a className="workspace-back" href="/workspace">{text("returnToWorkspace")}</a>
    </section>
  </IdentityShell>
  if (closed && stored) return <IdentityShell>
    <section className="identity-card">
      <h1>{statusText("sessionEnded")}</h1>
      <p>{statusText("sessionEndedSaved")}</p>
      <a className="workspace-back" href={signInLocation("sign-in", stored.contractHref)}>{statusText("signIn")}</a>
    </section>
  </IdentityShell>

  const semantic = stored?.reviewScenario && stored.modelChat?.semanticReview
    ? { review: stored.reviewScenario, models: stored.modelChat, decide: stored.decideScenario, onRevision: followRevision }
    : undefined
  const [projectId, contractId] = stored?.projectMap?.id.split("/") ?? []
  const actions = stored && canWrite ? editorActions({
    stored, notesHref, unsaved, canChat: !!chat, t: actionText,
    openPanel: openTab, overview: () => overviewTrigger.current?.click(),
    map: () => openLinkMap(active, "chat"),
    compare: stored.projectMap && draft.clauses[active] && excerpt(draft.clauses[active], outline).trim()
      ? () => openLinkMap(active, "compare") : undefined,
    preview: exportable && editor ? () => previewTrigger.current?.click() : undefined,
    openDialog(tool) {
      // All three dialogs are mounted by Checks and portal into the workspace.
      inspector.current?.querySelector<HTMLButtonElement>(`[data-check-tool="${tool}"]`)?.click()
    },
  }) : []
  return <ProposalScope value={stored && projectId && contractId ? {
    organisationId: stored.tabs.organisationId, actorId: stored.actorId,
    agreement: { projectId, contractId, revision: remote.confirmed.revision },
  } : undefined}>
  <div ref={workspace} className="workspace" data-reading={reading} data-stored={Boolean(stored)} data-tabs={Boolean(stored)}
    data-chat-focus={chatFocus || undefined}
    data-menu={stored?.menu && !visibleMenu.collapsed ? "shown" : undefined} data-menu-open={visibleMenu.open || undefined}
    data-appearance={darkAppearance ? "dark" : "light"}
    onFocusCapture={event => {
      if (sheetQuote && !canvas.current?.contains(event.target)) setSheetQuote(undefined)
    }}
    onPointerDown={event => {
      if (sheetQuote && !canvas.current?.contains(event.target as Node)) setSheetQuote(undefined)
      if (menu.open && !(event.target as Element).closest(".workspace-menu, .workspace-menu-toggle")) menu.setOpen(false)
    }}
    onKeyDown={event => {
      if (event.key !== "Escape" || (chatFocus && (event.defaultPrevented || event.nativeEvent.isComposing))) return
      if (sheetQuote) {
        setSheetQuote(undefined)
        return
      }
      if (menu.open) {
        menu.setOpen(false)
        event.currentTarget.querySelector<HTMLElement>(".workspace-menu-toggle:not([data-wide])")?.focus()
      } else if (chatFocus) {
        if (inspecting) closeInspector(true)
        else changeChatFocus(false)
      } else if (editable && clauseForm) cancelClause()
      else if (viewed || footnote || mobileInspector) closeInspector()
      else if (outlineVisible) {
        setOutlineVisible(false)
        focusControl(outlineControl.current)
      }
      setHint(null)
    }}>
    {pendingMove && <ClauseMoveReview move={pendingMove} stale={!canWrite || editor?.state.doc !== pendingMove.source}
      cancel={() => setPendingMove(undefined)} apply={() => confirmMove(pendingMove)} />}
    <header className="topbar">
      {stored?.menu && <WorkspaceMenuToggle label={stored.menu.label} menu={visibleMenu} />}
      <HomeLink />
      {stored ? <div className="breadcrumbs">
        <OrganisationSwitch organisationId={stored.tabs.organisationId} organisationName={stored.organisation}
          unsaved={unsaved} saving={remote.status === "saving"} canSave={canWrite && remote.status !== "conflict" && remote.status !== "unavailable"}
          saveError={remote.status === "retry" || remote.status === "conflict" || remote.status === "signed-out" || remote.status === "unavailable" ? remote.status : undefined}
          save={remote.save} />
        <ChevronRight /><a href={stored.projectHref} title={stored.project}>{stored.project}</a>
        <EditorSwitcher organisation={stored.organisation} project={stored.project} projectHref={stored.projectHref}
          scope={stored.tabs} navigation={contractTabs} unsaved={unsaved} />
      </div>
        : <div className="breadcrumbs"><span>{text("studio")}</span><ChevronRight /><span>{text("contracts")}</span></div>}
      <div className="header-end">{stored
        ? <>
          {!mapped && actions.length > 0 && <EditorOverview triggerRef={overviewTrigger} saved={remote.confirmed} unsaved={unsaved}
            title={agreement.title} openClause={selectClause} questions={displayQuestions} notices={notices} actions={actions} />}
          {stored.agentTarget && <AgentAlerts editor key={stored.actorId + stored.tabs.organisationId}
            organisation={stored.tabs.organisationId} actor={stored.actorId} />}
          <ContractShare origin={stored.origin} href={stored.contractHref} revision={remote.confirmed.revision} fixed={stored.fixed}
            clause={remote.confirmed.draft.order.includes(active) ? active : undefined} />
        </>
        : <><span className="sample-label">{text("sampleWorkspace")}</span><span className="avatar" aria-label={text("localWorkspace")}>CC</span></>}
        <ContractCommands draft={draft} editor={editor} editable={editable} selectClause={selectClause}
          openMap={editor && !mapped ? () => openLinkMap(active) : undefined}
          tabs={contractTabs.tabs.filter(tab => tab.href !== stored?.tabs.current.href)} openTab={contractTabs.open}
          openSplit={() => splitTrigger.current?.click()} openMerge={() => mergeTrigger.current?.click()}
          markDependency={() => dependencyTrigger.current?.click()}
          versionsHref={stored?.versionsHref} notesHref={notesHref} proposalsHref={stored?.proposalsHref} noteRevision={!unsaved ? remote.confirmed.revision : undefined}
          openPreview={exportable ? () => {
            if (stored) previewTrigger.current?.click()
            else window.print()
          } : undefined} searchHref={stored?.projectSearchHref} />
      </div>
    </header>

    {stored?.menu && <WorkspaceMenu {...stored.menu} menu={menu} reload />}
    {stored && <ContractTabs scope={stored.tabs} projectHref={stored.projectHref} navigation={contractTabs}>
      {chat && wideInspector && editable && !mapped && <Button className="contract-tab-focus" type="button"
        size="sm" variant="ghost" aria-controls={inspectorId} aria-pressed={chatFocus} title={chatText(chatFocus ? "restore" : "focus")} onClick={() => {
          if (!chatFocus) openTab("chat")
          changeChatFocus(!chatFocus)
        }}>
        <Columns2 data-icon="inline-start" aria-hidden="true" />{chatText("focus")}
      </Button>}
    </ContractTabs>}

    <header className="editor-bar">
      <div className="editor-controls">
        {stored && <ContractFileMenu href={stored.contractHref} revision={remote.confirmed.revision}
          fixed={stored.fixed} canWrite={canWrite} unsaved={unsaved} busy={!editor || exportState === "preparing"}
          download={exportable ? reviewDocx : undefined}
          preview={exportable ? () => previewTrigger.current?.click() : undefined} />}
        <ContractViewMenu view={cover ?? (!canWrite || reading ? "read" : "write")}
          canWrite={canWrite} ready={Boolean(editor)} darkSheet={darkSheet} changeView={changeDocumentView}
          changeSheet={changeSheet} container={workspace} trigger={viewTrigger}
          theme={{ dark: darkAppearance, toggle: toggleAppearance }}
          outline={{
            open: wideOutline && !reading ? !hideOutline : outlineVisible,
            toggle: () => (wideOutline && !reading ? desktopOutlineToggle : outlineControl).current?.click(),
          }}
          inspector={{ open: inspectorOpen, toggle: () => inspectorToggle.current?.click() }}
          compact={stored && {
            revision: remote.confirmed.revision, versionsHref: stored.versionsHref, clause: currentClause, questions: displayQuestions, openQuestions: () => openTab("questions"),
            colleagues: live.colleagues, showCursors, changeCursors: setShowCursors,
          }} />
        {editable && <ContractToolbar editor={editor} draft={draft} openClauseForm={openClauseFormAtCursor} splitTrigger={splitTrigger}
          mergeTrigger={mergeTrigger} dependencyTrigger={dependencyTrigger} variableSources={stored?.variableSources}
          contractReferences={stored?.referencesHref ? { href: stored.referencesHref, onLinked: refreshReferences } : undefined} />}
      </div>
      <div className="editor-status">
        <Button className="appearance-toggle" size="icon-sm" variant="ghost" aria-label={appearance("dark")} aria-pressed={darkAppearance}
          title={appearance(darkAppearance ? "toLight" : "toDark")} onClick={toggleAppearance}>
          {darkAppearance ? <Sun aria-hidden="true" /> : <Moon aria-hidden="true" />}
        </Button>
        <span role="status" className="export-status" data-error={exportState === "failed"}>
          {exportState === "idle" ? ""
            : exportState === "preparing" ? text("preparingDocx")
            : text(exportState === "started" ? "docxStarted" : "docxFailed")}
        </span>

      </div>
      <div className="document-actions">
        {stored && <Button className="map-toggle" variant="outline" aria-label={viewText("map")} title={viewText("map")} aria-pressed={mapped}
          disabled={!editor} onClick={() => changeDocumentView(!mapped ? "map" : reading || !canWrite ? "read" : "write")}>
          <Network aria-hidden="true" /><span>{viewText("map")}</span></Button>}
        {stored && exportable && <ContractPreview triggerRef={previewTrigger} href={stored.contractHref} revision={remote.confirmed.revision}
          clause={remote.confirmed.draft.order.includes(active) ? active : undefined}
          letterhead={remote.confirmed.letterhead ?? null} unsaved={unsaved} paginated={stored.paginatedPreview}
          savedDraft={remote.confirmed.draft} copySubstitutions={stored.copySubstitutions} />}
        {exportable && <Button className="print-control" variant="outline" aria-label={text("downloadDocx")} title={text("downloadDocx")}
          disabled={!editor || exportState === "preparing"} onClick={reviewDocx}><Download /><span>DOCX</span></Button>
        }
        {exportable && Boolean(stored?.copySubstitutions?.length) &&
          <dialog ref={copyReviewDialog} aria-labelledby={copyReviewHeading} className="snapshot-dialog contract-preview"
            onClose={event => { if (!event.currentTarget.open) setDocxReview(undefined) }}>
            <section className="p-4">
              <h2 id={copyReviewHeading}>{copyReviewText("downloadTitle")}</h2>
              {docxReview && <CopySubstitutionList fields={docxReview.fields} />}
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={() => copyReviewDialog.current?.close()}>{copyReviewText("back")}</Button>
                <Button disabled={!docxReview} onClick={() => {
                  if (!docxReview) return
                  copyReviewDialog.current?.close()
                  void downloadDocx(docxReview.draft)
                }}>{copyReviewText("download")}</Button>
              </div>
            </section>
          </dialog>}
        {!stored && <SnapshotDialog draft={draft} capture={editor ? () => draftFromEditor(editor.state.doc) : undefined}
          download={downloadDocx} exportBusy={exportState === "preparing"} />}
        {!stored && exportable && <Button className="print-control" variant="outline" aria-label={text("printDraft")} title={text("printDraft")}
          disabled={!editor} onClick={() => window.print()}><Printer /><span>{text("print")}</span></Button>}
        <Button ref={desktopOutlineToggle} className="outline-toggle" data-desktop variant="outline" size="icon" aria-label={t("toggle")} disabled={mapped}
          aria-controls={outlineId} aria-expanded={!hideOutline} onClick={() => {
            rememberLayoutAnchor(false)
            if (!hideOutline && clauseForm) {
              setClauseForm(null)
              setClauseTitleError(null)
              setOutlineVisible(false)
            }
            setFocusRequested(false)
            setOutlineCollapsed(!hideOutline)
          }}><ListTree /></Button>
        <Button ref={outlineControl} className="outline-toggle" data-overlay variant="outline" size="icon" aria-label={t("toggle")} disabled={mapped}
          aria-controls={outlineId} aria-expanded={outlineVisible}
          onClick={() => {
            if (!outlineVisible) {
              if (source.current) delete source.current.dataset.inspecting
              source.current = null
              setTrail([])
              setFootnote(null)
              setHint(null)
            }
            setOutlineVisible(!outlineVisible)
            setMobileInspector(false)
          }}><ListTree /></Button>
        {chat && <Button className="chat-trigger" variant="outline" disabled={mapped} aria-label={chatText("tab")}
          title={chatText("tab")} aria-controls={inspectorId}
          aria-pressed={shownTab === "chat" && inspectorOpen}
          onClick={() => openTab("chat")}>
          <MessageSquare data-icon="inline-start" aria-hidden="true" /><span>{chatText("tab")}</span>
        </Button>}
        {stored && chatAvailable && !stored.chatHref && !mapped &&
          <HomePopover className="chat-availability" title={chatText("disabledTitle")} label={chatText("disabledLabel")}
            trigger={<><MessageSquareOff data-icon="inline-start" aria-hidden="true" /><span>{chatText("tab")}</span></>}>
            <p>{chatText("disabledHelp")}</p>
          </HomePopover>}
        <Button ref={inspectorToggle} variant="outline" size="icon" disabled={mapped} aria-label={text("toggleInspector")} title={text("toggleInspector")} aria-controls={inspectorId}
          onClick={event => {
            if (!reading && window.matchMedia("(min-width: 1050px)").matches) {
              const next = !inspectorVisible
              if (!next) closeInspector()
              setInspectorVisible(next)
              try {
                localStorage.setItem(inspectorPreferenceKey, next ? "visible" : "hidden")
              } catch {
                // The inspector remains usable without local storage.
              }
            } else if (mobileInspector) closeInspector()
            else {
              source.current = event.currentTarget
              setMobileInspector(true)
              setOutlineVisible(false)
              requestAnimationFrame(() => inspectorClose.current?.focus({ preventScroll: true }))
            }
          }}><PanelRight /></Button>
      </div>
    </header>

    <div {...drag} className="work-area" data-inspector={inspectorVisible} data-reading={reading} data-outline-collapsed={hideOutline}
      style={{ "--inspector-width": `${inspectorSize.width}px` } as CSSProperties}>
      {mapped && <ClauseLinkMap draft={draft} title={agreement.title} start={mapStart?.clause ?? active} compare={mapStart?.compare} open={selectClause}
        discuss={chat && !reading ? id => {
          selectClause(id)
          openTab("chat")
        } : undefined}
        stored={stored?.projectMap && { ...stored.projectMap, revision: remote.confirmed.revision }}
        close={() => changeDocumentView(reading || !canWrite ? "read" : "write")} />}
      <nav className="outline-pane" id={outlineId} inert={mapped}
        aria-label={showingPages ? pagesText("navigation") : t("navigation")} data-open={outlineVisible}>
        {canBrowsePages && <div className="outline-view-controls" role="group" aria-label={pagesText("switch")}>
          <Button size="sm" variant="ghost" aria-pressed={!showingPages} onClick={() => setNavigationTab("outline")}>
            {t("heading")}
          </Button>
          <Button size="sm" variant="ghost" aria-pressed={showingPages} disabled={Boolean(clauseForm)}
            onClick={() => { setPagesOpened(true); setNavigationTab("pages") }}>
            {pagesText("pages")}
          </Button>
        </div>}
        {!showingPages && <>
          <div className="pane-label">
            <ListTree size={16} /><h2>{t("heading")}</h2>
            {editable && <>
              <Button ref={addControl} size="icon-sm" variant="ghost" aria-label={t("add")} title={t("add")}
                aria-expanded={clauseForm?.kind === "add"} onClick={() => showClauseForm({ kind: "add", after: active })}><Plus /></Button>
              <Button ref={renameControl} size="icon-sm" variant="ghost" aria-label={t("rename")} title={t("rename")}
                aria-expanded={clauseForm?.kind === "rename"} disabled={!editor || activeIndex < 0}
                onClick={() => showClauseForm({ kind: "rename", clause: active, heading: targetTitle(active, draft.clauses) })}><Pencil /></Button>
            </>}
          </div>
          <div className="outline-items" onKeyDown={navigateOutline} onBlur={event => {
            if (!event.currentTarget.contains(event.relatedTarget)) setOutlineFocus(null)
          }}>
            {[...outline.values()].map(({ id, number, depth }) => <button key={id} type="button" className="outline-item" data-move-clause={editable ? id : undefined}
              data-clause-depth={depth || undefined} style={depth ? { marginInlineStart: Math.min(depth, 4) * 7 } : undefined}
              tabIndex={outlineTabStop === id ? 0 : -1}
              aria-current={active === id ? "location" : undefined}
              onFocus={() => setOutlineFocus(id)} onClick={() => selectClause(id)}>
              <span>{String(number).padStart(2, "0")}</span><span>{targetTitle(id, draft.clauses)}</span>
            </button>)}
          </div>
          {clauseForm && <form className="outline-add" key={clauseForm.cursor ? clauseForm.kind + "-at-cursor" : clauseForm.kind} hidden={!editable} onSubmit={submitClauseTitle}>
            <label htmlFor="clause-title">{t("title")}</label>
            <input id="clause-title" name="clause-title" maxLength={clauseTitleLimit} required autoFocus
              defaultValue={clauseForm.kind === "rename" ? clauseForm.heading : ""}
              aria-invalid={Boolean(clauseTitleError)} aria-describedby={clauseTitleError ? "clause-title-error" : undefined} />
            {clauseTitleError && <p id="clause-title-error" role="alert">{clauseTitleError}</p>}
            <div className="outline-add-actions">
              <Button type="submit" size="sm">{clauseForm.kind === "rename" ? t("saveTitle") : t("submit")}</Button>
              <Button type="button" size="sm" variant="ghost" onClick={cancelClause}>{t("cancel")}</Button>
            </div>
          </form>}
          <div className="outline-footer">
            <span className="outline-count"><FileText size={15} />{t("count", { count: draft.order.length })}</span>
            {editable && <div className="outline-move" aria-label={text("moveSelected")}>
              <Button size="icon-sm" variant="ghost" disabled={!editor || !activePlacement?.previous}
                aria-label={text("moveSelectedUp")} title={text("moveSelectedUp")} onClick={() => reorder(-1)}><ArrowUp /></Button>
              <Button size="icon-sm" variant="ghost" disabled={!editor || !activePlacement?.next}
                aria-label={text("moveSelectedDown")} title={text("moveSelectedDown")} onClick={() => reorder(1)}><ArrowDown /></Button>
              <Button size="icon-sm" variant="ghost" disabled={!editor || !activePlacement?.parent}
                aria-label={t("promote")} title={t("promote")} onClick={() => reorder(-1, true)}><IndentDecrease aria-hidden="true" /></Button>
              <Button size="icon-sm" variant="ghost" disabled={!editor || !activePlacement?.previous}
                aria-label={t("nest")} title={t("nest")} onClick={() => reorder(1, true)}><IndentIncrease aria-hidden="true" /></Button>
              <RemoveClauseControl clause={active} disabled={!editor || draft.order.length <= 1} editor={editor} selectClause={selectClause} />
            </div>}
          </div>
        </>}
        {pagesOpened && canBrowsePages && stored && <DraftPageThumbnails href={stored.contractHref}
          revision={remote.confirmed.revision} saved={remote.confirmed.draft} active={active} available={draft.order}
          unsaved={unsaved} visible={showingPages} selectClause={selectClause} />}
      </nav>

      <main className="editor-area" aria-label={text("editor")} inert={mapped}>
        {structure && <h1 className="sr-only">{agreement.title}</h1>}
        {unapplied.length > 0 && <div className="recovery restored-values">
          <p role="alert">{text("valuesRestored", { count: unapplied.length, names: unapplied.map(field => field.name).join(", ") })}</p>
          <Button size="icon-xs" variant="ghost" type="button" aria-label={text("dismissValuesRestored")}
            onClick={() => setRestoredValues([])}><X /></Button>
        </div>}
        {structure && <ContractStructure draft={draft} active={active} editable={canWrite} open={selectClause} move={moveInStructure} />}
        <div className="canvas" ref={canvas} data-structure={structure || undefined} inert={structure} onScroll={() => {
          const focused = document.activeElement
          showHint(focused instanceof HTMLButtonElement && canvas.current?.contains(focused) ? focused : null)
        }} data-testid="canvas">
          <article className="paper" data-sheet-appearance={darkSheet ? "dark" : "light"}
            onMouseDown={event => { if (referenceButton(event) || footnoteButton(event)) event.preventDefault() }}
            onKeyDownCapture={event => {
              if (event.key !== "Enter" && event.key !== " ") return
              const note = footnoteButton(event)
              if (note) {
                event.preventDefault()
                event.stopPropagation()
                openFootnote(note)
                return
              }
              const button = referenceButton(event)
              const target = button?.dataset.reference
              if (button && isTarget(target)) {
                event.preventDefault()
                event.stopPropagation()
                openTarget(target, button, true)
              }
            }}
            onClick={openFromDocument} onMouseOver={hoverHint}
            onFocus={event => showHint(referenceButton(event))}
            onMouseOut={() => setHint(null)} onBlur={() => setHint(null)}>
            <header className="paper-header">
              <p className="paper-kicker">Commercial agreement<span className="print-draft"> · Draft</span></p>
              <h1>{agreement.title}</h1>
              {stored && <p className="paper-metadata"><span>{appearance("law")} · {remote.confirmed.governingLaw ?? appearance("lawPending")}</span>
              {remote.confirmed.briefRole && <span> · {text("ourRole", { role: remote.confirmed.briefRole })}</span>}
              {execution && <>{" · "}{text.rich("execution", {
                date: execution, time: date => <time dateTime={execution}>{date}</time>,
              })}</>}
              {assessment && <>{" · "}{text.rich("assessment", {
                date: assessment, time: date => <time dateTime={assessment}>{date}</time>,
              })}</>}
              {canWrite && <>{" · "}<a className="stored-project-link" href={stored.contractHref + "/settings"}>{appearance("changeLaw")}</a></>}
              {stored.quoteAnnotation && <>{" · "}<span id={passageDescriptionId}>{chatText("quotedWording")}</span></>}
              {stored.noteAnnotation && <>{" · "}<a id={passageDescriptionId} className="stored-project-link" href={stored.noteAnnotation.href}>
                {inspectorText("flaggedWording", { reason: inspectorText(`noteReasons.${stored.noteAnnotation.reason}`) })}
              </a></>}
              {stored.markerAnnotation && <>{" · "}<span id={passageDescriptionId}>
                {inspectorText("unfilledMarker", { field: stored.markerAnnotation.name })}
              </span></>}
              {stored.referenceAnnotation && <>{" · "}<span id={passageDescriptionId}>
                {inspectorText("unresolvedReferenceEvidence")}
              </span></>}
              </p>}
              {!stored && <p className="parties">{agreement.supplier} <span>and</span> {agreement.client}</p>}
            </header>
            {saveState === "recover" && <p className="recovery">{text("recovery")}</p>}
            {stored && remote.status === "conflict" && <div className="recovery">
              <p role="alert">{text("conflict")}</p>
              <div className="draft-conflict-actions">
                {remote.conflict && <DraftConflict key={remote.conflict.revision} base={remote.confirmed.draft}
                  mine={draft} saved={remote.conflict.draft} revision={remote.conflict.revision} apply={applyConflictResolution} />}
                <a href={remote.conflict ? `?revision=${remote.conflict.revision}` : "?"} target="_blank" rel="noopener">
                  {text("openSaved")}
                </a>
              </div>
            </div>}
            {stored && unsaved && (remote.status === "signed-out" || live.status === "signed-out") && <p className="recovery" role="alert">
              {statusText.rich("sessionEndedUnsaved", {
                link: content => <a href={signInLocation("sign-in", stored.contractHref)} target="_blank" rel="noopener">{content}</a>,
              })}
            </p>}
            {stored && (remote.status === "unavailable" || (!canWrite && unsaved)) && <p className="recovery" role="alert">
              {text("accessChanged")}
            </p>}
            <EditorContent editor={editor} className="editor-document" />
            {footnotes.length > 0 && <section className="print-footnotes" aria-labelledby="print-footnotes-title">
              <h3 id="print-footnotes-title">Footnotes</h3>
              <ol>{footnotes.map((text, index) => <li key={index}>{text}</li>)}</ol>
            </section>}
          </article>
          {chat && editor && editable && positionReady && <SelectionActions editor={editor} canvas={canvas}
            revision={remote.confirmed.revision} saved={!unsaved} pending={!!sheetQuote}
            covered={!wideInspector && mobileInspector}
            request={next => {
              if (next) setChatOpened(true)
              setSheetQuote(next)
            }} />}
        </div>
      </main>

      {editable && inspectorVisible && <InspectorWidth key={String(chatFocus)} {...inspectorSize} panelId={inspectorId} />}
      <aside className="inspector" id={inspectorId} ref={inspector} inert={mapped} aria-label={text("inspector")} data-open={mobileInspector}>
        <div className="pane-label inspector-heading">
          {inspectorTabs.length > 1
            ? <InspectorTabs scenarioNotice={checksNotice} id={inspectorId} tabs={inspectorTabs} selected={shownTab} select={showTab}
              openQuestions={questions !== undefined && displayQuestions ? { count: questions, label: displayQuestions } : undefined} />
            : <h2>{inspectorText("tabs.clause")}</h2>}
          <Button ref={inspectorClose} size="icon-xs" variant="ghost" aria-label={text("closeInspector")} onClick={() => closeInspector()}><X /></Button>
        </div>
        <InspectorPanel id={inspectorId} tab="clause" labelled={inspectorTabs.length > 1} hidden={shownTab !== "clause"}><div className="inspector-body">
          {inspecting && <Button className="-ml-2 mb-2" variant="ghost" size="sm" onClick={back}><ArrowLeft />{text("back")}</Button>}
          {footnote ? <>
            <h3 ref={heading} tabIndex={-1}>{text("footnote", { number: footnote.number })}</h3>
            <p className="passage footnote-passage">{footnotes[footnote.number - 1] === footnote.text
              ? footnote.text : text("footnoteChanged")}</p>
          </> : viewed ? <>
            <p className="eyebrow">{targetLabel(viewed, outline)}</p>
            <h3 ref={heading} tabIndex={-1}>{targetTitle(viewed, draft.clauses)}</h3>
            {clauseIdentity}
            {contextBody ? <>
              <InspectorPassage body={contextBody} order={outline} open={openTarget} />
              <Button className="mr-2" size="sm" variant="outline" onClick={() => selectClause(context)}><ArrowDown />{text("goToClause")}</Button>
            </> : <p className="passage">{text("clauseRemoved")}</p>}
            {editable && editor && documentReference && trail.length === 1 && <ClauseLinkDialog editor={editor} draft={draft}
              editing={{ source: documentReference, onChange: () => {
                if (source.current) delete source.current.dataset.inspecting
                source.current = null
                setDocumentReference(null)
                setTrail([])
                setMobileInspector(false)
              } }} />}
          </> : <>
            <p className="eyebrow">{text("currentClause")} {activePlacement?.number}</p>
            <h3>{contextTitle}</h3>
            {clauseIdentity}
            <div className="linked">
              <h4 className="reference-heading"><Link2 size={15} aria-hidden="true" />{text("linkedFrom")}</h4>
              {related.length === 0 && relatedContracts.length === 0 && <p className="empty-links">{text("noOutgoing")}</p>}
              {stored && related.length > 0 && <p className="reference-group">{contractText("thisContract", { title: agreement.title })}</p>}
              {shownRelated.map(([target, relationships]) => <button key={target} type="button" className="reference-card" data-target={target}
                data-unresolved={!draft.clauses[targetClause(target)] || undefined}
                {...passageMark({ clause: targetClause(target) })}
                onClick={event => openTarget(target, event.currentTarget)}>
                <span className="reference-card-label">{targetLabel(target, outline)}</span>
                <span className="reference-card-title">{targetTitle(target, draft.clauses)}<ChevronRight size={16} aria-hidden="true" /></span>
                {[...relationships].some(type => type !== "cross-reference") && <span className="reference-card-label">
                  {[...relationships].map(type => linkText(`relationships.${type}`)).join(" · ")}
                </span>}
              </button>)}
              <OutgoingContractReferences references={shownContracts} canConfirm={editable} confirming={confirming?.id}
                failed={confirmFailed} confirm={confirmReference} mark={link => passageMark({ link })} />
              {referenceStatus === "failed" && <p role="alert" className="identity-error">{contractText("failed")}{" "}
                <Button size="sm" variant="outline" onClick={() => void refreshReferences()}>{contractText("retry")}</Button></p>}
              {hiddenLinks > 0 && <Button size="sm" variant="ghost" onClick={() => setExpandedLinks(context)}>
                {text("showAllLinks", { count: related.length + relatedContracts.length })}</Button>}
            </div>
            {editor && contextBody && <DependentWordingList key={context} editor={editor} clause={context} draft={draft} editable={editable}
              open={openTarget} mark={clause => passageMark({ clause })} />}
            {impact}
            <IncomingContractReferences references={incomingRemoved} heading={contractText("incomingRemoved")} />
            {possibleTargets.length > 0 && <section className="linked" aria-label={text("possible")}>
              <h4>{text("possible")}</h4>
              {possibleTargets.map(target => <button key={target} type="button" className="reference-card" data-target={target}
                onClick={event => openTarget(target, event.currentTarget)}>
                <span className="reference-card-label">{targetLabel(target, outline)}</span>
                <span className="reference-card-title">{targetTitle(target, draft.clauses)}<ChevronRight size={16} aria-hidden="true" /></span>
              </button>)}
            </section>}
          </>}
          {viewed && impact}
          {!footnote && contextBody && <>
            <ClauseOrigins clause={context} draft={draft} inspect={openTarget} />
          </>}
          {!inspecting && <>
            {stored?.proposalsHref && !stored.fixed &&
              remote.confirmed.draft.clauses[context] && <OpenClauseProposals
                key={`${context}:${remote.confirmed.revision}:${reading}:${cover}`} href={stored.contractHref}
                editor={editor} clause={context} revision={remote.confirmed.revision}
                saved={!unsaved} sheetVisible={!cover && positionReady} reveal={() => setMobileInspector(false)} />}
            {(proposalsHref || notesHref) && <p className="linked clause-records">
              {proposalsHref && <a className="stored-project-link" href={proposalsHref}>{proposalText("title")}</a>}
              {notesHref && <a className="stored-project-link" href={notesHref}>{text("internalNotes")}</a>}
            </p>}
          </>}
          {!inspecting && stored?.rationaleHref && remote.confirmed.draft.clauses[context] &&
            <RecentClauseRationale key={context} href={stored.rationaleHref} clause={context}
              revision={remote.confirmed.revision} saved={!unsaved} />}
        </div></InspectorPanel>
        {canWrite && stored?.draftingGuidance && <InspectorPanel id={inspectorId} tab="questions" labelled hidden={shownTab !== "questions"}>
          <DraftingQuestions guidance={stored.draftingGuidance} draft={draft}
            linkedQuestion={linkedQuestion} showAllQuestions={() => setLinkedQuestion(undefined)}
            active={active} goToClause={selectClause} inspect={openTarget} editor={editor}
            contractHref={stored.contractHref} saved={!unsaved} revision={remote.confirmed.revision} />
        </InspectorPanel>}
        {canWrite && stored && <InspectorPanel id={inspectorId} tab="checks" labelled hidden={shownTab !== "checks"}>
          <SavedDraftCheck saved={remote.confirmed} starter={stored.integrityStarter} href={stored.contractHref} unsaved={unsaved} />
          {stored.contractTests && <ContractTests saved={remote.confirmed} active={active} unsaved={unsaved}
            manage={stored.contractTests} models={stored.modelChat} visible={shownTab === "checks"} onNotice={setTestNotice}
            memoryRevision={memoryRevision} />}
          {stored.dealHref && <Button type="button" variant="outline" disabled={unsaved} data-deal-open=""
            onClick={() => window.location.assign(stored.dealHref!)}>
            <FileSearch data-icon="inline-start" aria-hidden="true" />{dealText("title")}
          </Button>}
          {stored.negotiationHref && <Button type="button" variant="outline" disabled={unsaved} data-neg-open=""
            onClick={() => window.location.assign(stored.negotiationHref!)}>
            <MessagesSquare data-icon="inline-start" aria-hidden="true" />{negotiationText("title")}
          </Button>}
          {stored.loadScenarioBasis && <ScenarioChecks semantic={semantic} onNotice={setScenarioNotice} saved={remote.confirmed} load={stored.loadScenarioBasis}
            href={stored.contractHref} unsaved={unsaved} />}
          {stored.manageExperience && <CompanyExperience initial={stored.initialExperience} visible={shownTab === "checks"}
            manage={stored.manageExperience} draft={remote.confirmed.draft} models={stored.modelChat}
            generate={stored.generateScenario} semantic={semantic} briefRole={remote.confirmed.briefRole}
            organisationName={stored.organisation} revision={remote.confirmed.revision} href={stored.contractHref}
            unsaved={unsaved} onNotice={setExperienceNotice} />}
        </InspectorPanel>}
        {chat && stored && <InspectorPanel id={inspectorId} tab="chat" labelled hidden={shownTab !== "chat"}>
          {chatOpened && <DocumentChat document={remote.confirmed} negotiation={!!stored?.negotiationHref} workspaceActions={actions} source={chat}
            agreementLabel={stored.project + " · " + stored.title}
            hidden={shownTab !== "chat" || (wideInspector && !reading && !inspectorVisible)}
            inspectorOpen={inspectorOpen} modelOptions={stored?.modelChat} loadRevision={stored.loadScenarioBasis}
            manageMemory={stored?.contractTests} extractMemory={stored?.extractMemory} memoryChanged={() => setMemoryRevision(value => value + 1)}
            contractHref={stored.contractHref} actorId={stored.actorId}
            focusLayout={canFocusChat ? { active: chatFocus, toggle: () => changeChatFocus(!chatFocus) } : undefined}
            editor={editor} agentTarget={stored?.agentTarget} onlineResearch={stored?.onlineResearch} onRevision={followRevision}
            documentPending={remote.status !== "saved"} saved={!unsaved && !cover && positionReady && canWrite && !reading}
            sheetQuote={sheetQuote} finishQuote={finishQuote}
            showReview={() => { setInspectorVisible(true); setMobileInspector(true) }}
            revealSheet={wideInspector ? undefined : () => closeInspector()}
            revision={remote.confirmed.revision} assessment={assessment} clause={chatOutline?.has(active)
              ? { id: active, label: targetLabel(active, chatOutline) + " · " + targetTitle(active, remote.confirmed.draft.clauses), topic: clauseTopic } : undefined}
            browse={browseChatPassage} />}
        </InspectorPanel>}
      </aside>
    </div>
    <footer className="contract-status" aria-label={statusText("label")}>
      <div className="contract-save">
        <span className="save-status" role="status" data-error={saveError}>
          {saveError ? <CircleAlert /> : !unsaved && !reconnecting && (canWrite || !stored) ? <Check /> : null}
          {stored ? remoteLabel : localLabel}
          {remote.status === "saved" && confirmTime}
        </span>
        {remote.status !== "saved" && confirmTime}
        {stored && canWrite && (remote.status === "retry" || remote.status === "signed-out" || remote.status === "unavailable") &&
          <Button size="sm" variant="outline" onClick={remote.save}>{statusText("retry")}</Button>}
        {!stored && saveState === "failed" && <Button size="sm" variant="outline" onClick={() => save(latest.current)}>{statusText("retry")}</Button>}
      </div>
      {stored && <div className="contract-status-details">
        <a href={stored.versionsHref} title={statusText("revision", { number: remote.confirmed.revision })}>
          <span className="status-full">{statusText("revision", { number: remote.confirmed.revision })}</span>
          <span className="status-short">{statusText("shortRevision", { number: remote.confirmed.revision })}</span>
        </a>
        <DraftColleagues people={live.colleagues} locations={connectedLocations}
          showCursors={showCursors} setShowCursors={setShowCursors} />
        {currentClause && <span className="status-clause" title={currentClause}>{currentClause}</span>}
        {displayQuestions && <button type="button" className="status-questions" disabled={mapped}
          onClick={() => openTab("questions")}>{displayQuestions}</button>}
      </div>}
    </footer>
    {hint?.dependencies && <div className="reference-hint" style={{ [hint.above ? "bottom" : "top"]: hint.edge, left: hint.left }} aria-hidden="true">
      <span className="reference-hint-label">{linkText("dependency.title")}</span>
      {hint.dependencies.map(({ target, relationship }) => <div key={`${target} ${relationship}`}>
        <strong>{targetLabel(target, outline)}{draft.clauses[target] && ` · ${targetTitle(target, draft.clauses)}`}</strong>
        <p>{linkText(`relationships.${relationship}`)}</p>
      </div>)}
    </div>}
    {hint?.target && hint.target !== trail[0] && <div className="reference-hint" style={{ [hint.above ? "bottom" : "top"]: hint.edge, left: hint.left }} aria-hidden="true">
      <span className="reference-hint-label">{targetLabel(hint.target, outline)}</span>
      <strong>{targetTitle(hint.target, draft.clauses)}</strong><p>{hintedBody ? excerpt(hintedBody, outline) : text("clauseRemoved")}</p>
    </div>}
  </div>
  </ProposalScope>
}
