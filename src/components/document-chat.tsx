// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useEffectEvent, useId, useLayoutEffect, useMemo, useRef, useState } from "react"
import { flushSync } from "react-dom"
import { AgentTaskPane, TaskFollowUp, TaskOutcome, TaskProgress, taskErrors, type TaskEntry, type TaskStart, type TaskCompletion } from "./agent-task"
import { usePlaybookMonitor, WatchShortcut } from "./playbook-monitor"
import { ChatReviewPlan } from "./chat-review-plan"
import { ReviewFollowUp } from "./review-follow-up"
import { catalogue, checkpoint, reviewGroups, type RevisionChoice } from "@/lib/review-continuation"
import { ChatPlanAnswer, groupPlanTurns } from "./chat-plan-answer"
import { protectedRole } from "@/lib/scenario-regression"
import { ChatTools, type ChatAction } from "./chat-tools"
import { ChatActivity } from "./chat-activity"
import { ChatLocalProcessing } from "./chat-local-processing"
import { ChatWording } from "./chat-wording"
import type { LoadRules } from "@/lib/chat-rules"
import type { LoadFacts } from "@/lib/chat-facts"
import { schedulesBody, type LoadSchedules } from "@/lib/chat-schedules"
import { asksForWording, wordingBody, type WordingRequest, type WordingResult } from "@/lib/chat-wording"
import { chatRecordBody, lookupBody, localLookup, type ActivityRequest, type ActivityResult, type LocalLookup, type QuestionResult } from "@/lib/chat-activity"
import { suggestedChatActions } from "@/lib/chat-intent"
import { ArrowLeft, ArrowUp, ArrowUpRight, BookOpen, BookOpenCheck, Brain, Building2, ChevronDown, ChevronRight, ClipboardList, Columns2, FileCheck2, FileSearch, FolderClock, Link2, NotebookText,
  ListChecks, ListOrdered, MessageSquare, MessageSquarePlus, MessagesSquare, PanelsLeftBottom, Scale, Search, ShieldAlert,
  TextQuote, WandSparkles, X } from "lucide-react"
import { useFormatter, useLocale, useTranslations } from "next-intl"
import { Button, buttonVariants } from "@/components/ui/button"
import { clearModelSources, ModelQuestionPanel, reviewDraft, type ModelDraft } from "@/components/model-question"
import type { Editor } from "@tiptap/react"
import { ChatSources } from "@/components/chat-sources"
import { SmartMemory } from "@/components/smart-memory"
import type { RunContractTest } from "@/lib/contract-tests"
import { ResearchEvidence } from "@/components/legal-research"
import { ChatClauseContext, includedClauses, needsClauseChoice, nextAttachment, type ClauseSet, type ChatClause } from "./chat-clause-context"
import { ChatReferencePicker, type OpenLocalLookup } from "./chat-reference-picker"
import { ChatSessionSearch, useChatCitations } from "./chat-session-search"
import { ChatSessionForm } from "./chat-session-form"
import { resolveChatQuotes } from "@/lib/chat-quotes"
import { useCitationLookup, type ChatSelection } from "./chat-citation"
import { ChatQuotes, includedRanges, nextQuotes, type QuoteSet, type QuoteTarget, type SheetQuote, type SheetResult } from "./chat-quotes"
import { AgentReview, matchesEdit, ReviewLink } from "@/components/agent-review"
import { AgreementReview, recordReviewDecision } from "@/components/agreement-review"
import { DisputeSimulation, type SimulationSeed } from "@/components/dispute-simulation"
import { confirmAgentDecision } from "@/app/workspace/agent-decision"
import { confirmReviewDecision } from "@/app/workspace/review-decision"
import type { AgentDecision, AgentEdit } from "@/lib/agent-edits"
import type { AttackSetup } from "@/lib/contract-attack"
import type { ReviewDecision, ReviewDecisionResult } from "@/lib/contract-review"
import type { ConfirmedDraft, StoredDraft } from "@/lib/draft-save"
import type { NegotiationFinding } from "@/lib/negotiation"
import type { ModelChatOptions } from "@/lib/model-chat"

import type { ChatMessage, ChatPassage, CitationRequest, Conversation, ConversationQuestion, ResolvedCitation } from "@/lib/document-conversation"
import "./document-chat.css"
export type { ChatPassage } from "@/lib/document-conversation"

export type DocumentChatSource = {
  facts: LoadFacts
  rules: LoadRules
  schedules: LoadSchedules
  wording(input: WordingRequest, signal: AbortSignal): Promise<WordingResult>
  lookup(input: ActivityRequest & LocalLookup, signal: AbortSignal): Promise<ActivityResult | QuestionResult>
  list(signal: AbortSignal): Promise<Conversation[]>
  start(id: string, name: string, signal: AbortSignal): Promise<Conversation>
  citation(input: CitationRequest, signal: AbortSignal): Promise<ResolvedCitation>
  send(input: ConversationQuestion, signal: AbortSignal): Promise<Conversation>
}

// Resolve the fragment only against the current author's freshly loaded sessions.
// The fragment itself is never sent to the server or interpolated into a selector.
type TurnLink = { session: string; turn: string }
type SimulationLink = { session: string; simulation: string }
function taskDestination(hash: string, conversations: Conversation[]): TurnLink | SimulationLink | null | undefined {
  if (!hash.startsWith("#chat?")) return
  const params = new URLSearchParams(hash.slice(6))
  const session = conversations.find(item => item.id === params.get("session"))
  if (params.size !== 2 || !session) return null
  const simulation = params.get("simulation")
  if (simulation) return { session: session.id, simulation }
  const turn = params.get("turn")
  if (!turn || !session.messages.some(message => message.role === "assistant" && message.id === turn + "-answer")) return null
  return { session: session.id, turn }
}

function questionBody({ conversation, id, text, revision, clause, clauses, quotes, quoteHead }: ConversationQuestion) {
  return JSON.stringify({ action: "send", conversation, id, text, revision, clause, clauses, quotes, quoteHead })
}

export function documentChatSource(href: string): DocumentChatSource {
  async function post<Result>(body: string, signal: AbortSignal): Promise<Result> {
    const response = await fetch(href, {
      method: "POST", mode: "same-origin", credentials: "same-origin", cache: "no-store", redirect: "error", signal,
      headers: { "content-type": "application/json" }, body,
    })
    if (!response.ok) throw Error("chat_unavailable")
    return response.json()
  }
  return {
    list: signal => post(JSON.stringify({ action: "open" }), signal),
    lookup: (input, signal) => post(lookupBody(input), signal),
    wording: (input, signal) => post(wordingBody(input), signal),
    facts: (input, signal) => post(chatRecordBody("facts", input), signal),
    rules: (input, signal) => post(chatRecordBody("rules", input), signal),
    schedules: (input, signal) => post(schedulesBody(input), signal),
    start: (id, name, signal) => post(JSON.stringify({ action: "start", id, name }), signal),
    citation: (input, signal) => post(JSON.stringify({ action: "citation", ...input }), signal),
    send: (input, signal) => post(questionBody(input), signal),
  }
}

type ChatLookup = LocalLookup | { action: "wording" }

function ProcessingDetails({ lookup, ...question }: Omit<ConversationQuestion, "id"> & { lookup?: ChatLookup }) {
  const t = useTranslations("documentChat")
  if (lookup?.action === "wording") return <ChatLocalProcessing text="" body="" help={t("wording.open")} />
  // The submission UUID is generated on send. Every UUID occupies the same 36 ASCII bytes.
  const body = lookup ? lookupBody({ ...question, ...lookup }) :
    question.text ? questionBody({ ...question, id: "00000000-0000-4000-8000-000000000000" }) : ""
  return <ChatLocalProcessing body={body} text={lookup ? "" : question.text}
    help={t(lookup ? "activity.processing" : question.quotes ? "localQuoteProcessing" : question.clauses ? "localSetProcessing" : "processingHelp")} />
}

export function DocumentChat({ source, actorId, document: confirmed, negotiation, workspaceActions, hidden, inspectorOpen, revision, clause, assessment, browse, modelOptions, contractHref, manageMemory, extractMemory, memoryChanged,
  editor, agentTarget, agreementLabel, loadRevision, onRevision, documentPending, saved, showReview, revealSheet, focusLayout, onlineResearch, sheetQuote, finishQuote }: {
  agreementLabel: string
  loadRevision?: StoredDraft["loadScenarioBasis"]
  sheetQuote?: SheetQuote
  finishQuote: (result: SheetResult) => void
  document: ConfirmedDraft
  actorId: string
  negotiation: boolean
  workspaceActions: ChatAction[]
  onlineResearch?: boolean
  focusLayout?: { active: boolean; toggle: () => void }
  editor: Editor | null
  agentTarget: StoredDraft["agentTarget"]
  onRevision: (next: ConfirmedDraft) => void
  documentPending: boolean
  saved: boolean
  showReview: () => void
  revealSheet?: () => void
  source: DocumentChatSource
  modelOptions?: ModelChatOptions
  manageMemory?: RunContractTest
  extractMemory?: StoredDraft["extractMemory"]
  memoryChanged: () => void
  contractHref?: string
  hidden: boolean
  // A tablet can reveal a highlighted edit on the sheet while its chat remains active.
  inspectorOpen: boolean
  revision: number
  clause?: ChatClause
  assessment?: string | null
  browse: (passage: ChatPassage, origin: HTMLButtonElement) => void
}) {
  const t = useTranslations("documentChat")
  const planText = useTranslations("reviewPlan")
  const playbookText = useTranslations("playbooks")
  const taskText = useTranslations("agentTask")
  const centre = useTranslations("taskCentre")
  const [destination, setDestination] = useState<TurnLink | null>()
  const followTask = useRef(true)
  const [execution, setExecution] = useState<TaskEntry>()
  const [interruption, setInterruption] = useState<{ session: string; revision: number; message: string }>()
  const taskTrigger = useRef<HTMLElement | null>(null)
  const [planning, setPlanning] = useState<{ session: string; initial: string; fromModel: boolean; choice?: RevisionChoice; library?: boolean }>()
  const locale = useLocale() === "ru" ? "ru" : "en-GB"
  const [privateFindings, setPrivateFindings] = useState<Record<string, NegotiationFinding>>({})
  const planButton = useRef<HTMLButtonElement>(null)
  const actionText = useTranslations("editorActions")
  const modelT = useTranslations("modelChat")
  const researchT = useTranslations("legalResearch")
  const reviewT = useTranslations("agreementReview")
  const attackT = useTranslations("contractAttack")
  const simulationT = useTranslations("simulation")
  const [simulation, setSimulation] = useState<{ conversation: string; seed?: SimulationSeed; linkedId?: string }>()
  const format = useFormatter()
  const messageId = useId()
  const [conversations, setConversations] = useState<Conversation[]>()
  const [selection, setSelection] = useState<string>()
  const [reviewTurn, setReviewTurn] = useState<string>()
  const [showSources, setShowSources] = useState(false)
  const sourcesButton = useRef<HTMLButtonElement>(null)
  const memoryButton = useRef<HTMLButtonElement>(null)
  const [memory, setMemory] = useState<{ session: string; message: string }>()
  const [activity, setActivity] = useState<ChatLookup & { session: string }>()
  function closeLookup() {
    setActivity(undefined)
    requestAnimationFrame(() => composerArea.current?.querySelector("textarea")?.focus({ preventScroll: true }))
  }
  const memoryT = useTranslations("smartMemory")
  const sourcesT = useTranslations("chatSources")
  const reviewLinks = useRef(new Map<string, HTMLButtonElement>())
  const [decisionProblem, setDecisionProblem] = useState<{ id: string; status: "invalid" | "stale" | "unavailable" }>()
  const [modelMode, setModelMode] = useState(false)
  const [modelDrafts, setModelDrafts] = useState<Record<string, ModelDraft>>({})
  const parkedQuestions = useRef(new Map<string, ModelDraft>())
  const [attackSession, setAttackSession] = useState<string>()
  const [attackDrafts, setAttackDrafts] = useState<Record<string, ModelDraft | undefined>>({})
  const [search, setSearch] = useState("")
  const [searching, setSearching] = useState(false)
  const searchButton = useRef<HTMLButtonElement>(null)
  const searchInput = useRef<HTMLInputElement>(null)
  const [dismissed, setDismissed] = useState<string>()
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [attachments, setAttachments] = useState<Record<string, ClauseSet | undefined>>({})
  const [localQuotes, setLocalQuotes] = useState<Record<string, QuoteSet | undefined>>({})
  const [attempt, setAttempt] = useState(0)
  const [problem, setProblem] = useState<"loadFailed" | "sendFailed">()
  const [starting, setStarting] = useState<{ quote?: QuoteSet }>()
  const draftModes = useRef(new Map<string, "local" | "model" | "attack">())
  const [busy, setBusy] = useState(false)
  const [restoring, setRestoring] = useState(false)
  const pending = useRef<AbortController>(null)
  const pendingList = useRef<AbortController>(null)
  const composer = useRef<HTMLTextAreaElement>(null)
  const openLocalLookup = useRef<OpenLocalLookup>(null)
  const composerArea = useRef<HTMLDivElement>(null)
  const transcript = useRef<HTMLOListElement>(null)
  const submissions = useRef(new Map<string, { id: string; identity: string }>())
  const current = conversations?.find(conversation => conversation.id === selection)
  const activityOpen = !!(activity && agentTarget && activity.session === current?.id && inspectorOpen && !hidden && !restoring)
  useLayoutEffect(() => {
    if (activity && !activityOpen) setActivity(undefined)
  }, [activity, activityOpen])
  const monitor = usePlaybookMonitor(agentTarget, actorId, revision, !!current && !hidden && !restoring)
  const groups = useMemo(() => reviewGroups(current?.messages ?? []), [current?.messages])
  const latest = useMemo(() => current && checkpoint(current.messages, revision,
    catalogue(confirmed, modelOptions, !!manageMemory, negotiation).kinds, locale, groups),
    [current, revision, confirmed, modelOptions, manageMemory, negotiation, locale, groups])
  const canSimulate = Boolean(modelOptions?.simulation && contractHref && current && !restoring)
  const draft = current ? drafts[current.id] ?? "" : ""
  const attachment = current && attachments[current.id]
  const included = includedClauses(attachment)
  const passages = current && localQuotes[current.id]
  const ranges = includedRanges(passages)
  const quoting = !!passages && !!ranges?.length
  const confirmEarlier = quoting && passages.revision !== revision && passages.retainedAt !== revision
  const outdated = (!!included?.length && !!attachment && (documentPending || needsClauseChoice(attachment, revision))) ||
    (quoting && (!saved || documentPending)) || confirmEarlier
  const attachedId = !outdated && included?.length === 1 ? included[0] : undefined
  const clauses = !outdated && included && included.length > 1 ? included : undefined
  const text = draft.trim()
  const localQuestion = {
    text, revision: quoting ? passages.revision : included?.length && attachment ? attachment.revision : revision,
    clause: attachedId, clauses,
    ...(quoting && { quotes: ranges }), ...((quoting || attachedId || clauses) && { quoteHead: revision }),
  }
  function changeAttachment(value?: ClauseSet) {
    if (current) setAttachments(previous => ({ ...previous, [current.id]: value }))
    composer.current?.focus()
  }
  function changeLocalQuotes(next?: QuoteSet) {
    if (current) setLocalQuotes(previous => ({ ...previous, [current.id]: next }))
  }
  function addLocalReference(selection: ChatSelection) {
    if ("attachment" in selection) changeAttachment(selection.attachment)
    else changeLocalQuotes({ ...selection.passages, destination: "local" })
  }
  const needle = search.trim().toLocaleLowerCase()
  const citations = useChatCitations(current?.messages, search)
  const visible = current?.messages.filter((message, index, all) =>
    !needle || [message, all[index % 2 ? index - 1 : index + 1]].some(item =>
      item?.text.toLocaleLowerCase().includes(needle) || item?.passages?.some(source => citations.hits.has(source)) ||
      item?.edits?.some(edit => matchesEdit(edit, needle)) ||
      item?.review?.findings.some(finding => finding.edits.some(edit => matchesEdit(edit, needle)) ||
        [finding.title, finding.party, finding.risk, finding.question, ...Object.values(finding.dispute ?? {}),
          ...finding.evidence.map(item => item.quote), item.review?.attack?.opponent ?? ""]
          .some(field => field.toLocaleLowerCase().includes(needle))))) ?? []
  const canDecide = Boolean(agentTarget && editor && saved && !hidden && !restoring && !showSources && !memory && !activityOpen)
  function closeSearch() {
    setSearching(false)
    setSearch("")
    searchButton.current?.focus({ preventScroll: true })
  }
  function closeSources() {
    setShowSources(false)
    requestAnimationFrame(() => sourcesButton.current?.focus({ preventScroll: true }))
  }

  function backToChat() {
    if (!reviewTurn) return
    setReviewTurn(undefined)
    requestAnimationFrame(() => {
      const link = reviewLinks.current.get(reviewTurn)
      link?.focus({ preventScroll: true })
      link?.scrollIntoView({ block: "nearest" })
    })
  }

  useEffect(() => {
    setDecisionProblem(undefined)
  }, [selection, reviewTurn, revision, canDecide])
  const agentField = modelOptions?.fields.includes("clause") ? "clause" :
    modelOptions?.fields.includes("document") ? "document" : undefined
  const canResearch = Boolean(onlineResearch && modelOptions?.research && modelOptions.purposes.includes("drafting") &&
    modelOptions.fields.includes("clause") && modelOptions.fields.includes("question"))
  const canReview = Boolean(modelOptions?.purposes.includes("review") && modelOptions.fields.includes("document"))
  const activeModel = modelMode && modelOptions
  const attacking = Boolean(canReview && current && attackSession === current.id)
  const modelDraft: ModelDraft | undefined = current && activeModel ? (attacking ? attackDrafts : modelDrafts)[current.id] ?? {
    question: "", purpose: activeModel.purposes[0], field: "question",
  } : undefined
  // Keep scenario text separate from every other model task, even when switching back before sending.
  function startAttack(source?: { setup: AttackSetup; turn: string }) {
    if (!current || !canReview || !saved || busy) return
    const previous = source && current.messages.find(message => message.role === "user" && message.id === source.turn)
    const setup: AttackSetup = source?.setup ?? {
      profile: "difficult", protectedParty: attackT("supplier"), opponent: attackT("client"),
    }
    const { profile, protectedParty, opponent, focus } = setup
    const next = { ...reviewDraft(previous?.text ?? attackT("prompt")), attack: { profile, protectedParty, opponent, focus } }
    setAttackDrafts(prior => !source && prior[current.id] ? prior : { ...prior, [current.id]: next })
    setAttackSession(current.id)
    setModelMode(true)
  }
  function draftQuestion(prior?: ModelDraft) {
    return prior?.consistency && prior.question === reviewT("prompt") ? "" : prior?.question ?? ""
  }
  const questionLabel = t(modelOptions?.models.every(item => item.provider === "OpenAI") ? "modelQuestion" : "askModel")
  const canEdit = Boolean(modelOptions?.purposes.includes("drafting") && agentField)
  const task = attacking ? "attack" : modelDraft?.research ? "research" : modelDraft?.consistency ? "review" :
    modelDraft?.agent ? "edit" : "question"
  const taskLabel = { attack: attackT("action"), review: reviewT("action"), research: researchT("action"),
    edit: modelT("agent"), question: questionLabel }
  function resumeQuestion(session: string) {
    const parked = parkedQuestions.current.get(session)
    parkedQuestions.current.delete(session)
    return parked
  }
  function chooseTask(next: typeof task, purpose?: ModelDraft["purpose"]) {
    if (!current || !modelOptions || busy) return
    if (next === "attack") return startAttack()
    const previous = modelDrafts[current.id]
    // Specialist tasks never inherit a pin or consume a pending omission.
    if (next !== "question" && previous && !previous.agent && (previous.attachment || previous.passages || previous.interruption)) {
      parkedQuestions.current.set(current.id, previous)
    }
    const question = draftQuestion(previous)
    const interruption = previous?.agent ? previous.interruption : undefined
    let value: ModelDraft
    if (next === "review") {
      value = previous?.consistency ? previous : reviewDraft(question.trim() ? question : reviewT("prompt"))
    } else if (next === "research") {
      value = { question, purpose: "drafting", agent: true, field: "clause", research: "auto", interruption }
    } else if (next === "edit" && agentField) {
      value = { question, purpose: "drafting", agent: true, field: agentField, interruption }
    } else {
      value = resumeQuestion(current.id) ?? (previous && !previous.agent && !previous.consistency ? previous :
        { question, purpose: modelOptions.purposes[0], field: "question", interruption })
      if (purpose && value.purpose !== purpose) {
        value = { ...value, purpose, route: undefined, depth: undefined }
      }
    }
    setAttackSession(undefined)
    setModelDrafts(previous => ({ ...previous, [current.id]: value }))
    setModelMode(true)
  }
  const tools = [
    { task: "question", icon: MessageSquare, available: !!modelOptions },
    { task: "edit", icon: ListChecks, available: canEdit },
    { task: "research", icon: Scale, available: canResearch },
    { task: "review", icon: FileSearch, available: canReview },
    { task: "attack", icon: ShieldAlert, available: canReview },
  ] as const
  const actions: ChatAction[] = []
  const modelKeywords = {
    question: "ask question model ai модель вопрос ии", edit: "agent edits rewrite редактировать переписать",
    attack: "attack my contract challenge атака оппонент", research: "research legal law case закон судебные дела",
    review: "review risks contradictions проверка договора риски противоречия",
  }
  for (const { task: id, icon, available } of tools) {
    if (!available || (activeModel && task === id)) continue
    const hint = id !== "question" && !saved ? modelT("saveFirst") :
      id === "research" && !clause ? actionText("clauseNeeded") : undefined
    actions.push({ id, icon, group: actionText("models"), label: taskLabel[id], description: actionText(id + "Help"),
      keywords: modelKeywords[id], disabled: !!hint, hint, run: () => chooseTask(id) })
  }
  if (current && canSimulate) actions.push({
    id: "simulation", group: actionText("models"), label: simulationT("title"), icon: MessagesSquare,
    keywords: "dispute simulation спор симуляция", description: actionText("simulationHelp"),
    run: () => setSimulation({ conversation: current.id }),
  })
  if (agentTarget) actions.push({
    id: "sources", group: actionText("context"), label: sourcesT("title"), icon: BookOpen,
    keywords: "saved sources citations источники ссылки", description: actionText("sourcesHelp"),
    run: () => setShowSources(true),
  })
  if (agentTarget && current) for (const scope of ["project", "organisation"] as const) {
    actions.push({
      id: scope + "Activity", group: actionText("context"), label: t("activity." + scope),
      icon: scope === "project" ? FolderClock : Building2, description: t("activity." + scope + "Help"),
      keywords: scope === "project" ? "project activity changes изменения проекта" : "organisation activity changes изменения организации",
      run: () => setActivity({ session: current.id, scope, action: "activity" }),
    })
  }
  if (agentTarget && current) actions.push({
    id: "draftingQuestions", group: actionText("context"), label: t("questions.title"), icon: ClipboardList,
    description: t("questions.help"), keywords: "open questions project organisation открытые вопросы проект организация",
    run: () => setActivity({ session: current.id, scope: "project", action: "questions" }),
  })
  function openMemory() {
    if (current && saved && !busy) setMemory({ session: current.id, message: task === "question" ? modelDraft?.question ?? draft : "" })
  }
  if (modelOptions && extractMemory && manageMemory) actions.push({
    id: "memory", group: actionText("context"), label: memoryT("open"), icon: Brain,
    keywords: "memory client facts память факты", description: actionText("memoryHelp"),
    disabled: !saved, hint: modelT("saveFirst"), run: openMemory,
  })
  const canRepair = Boolean(agentTarget && canReview && canEdit && modelOptions?.fields.includes("question") &&
    catalogue(confirmed, modelOptions, !!manageMemory, negotiation).review.length)
  function openTask(start: TaskStart) {
    if (!current || !canDecide || !canRepair || busy) return
    taskTrigger.current = document.activeElement as HTMLElement | null
    setExecution({ ...start, conversation: current.id, revision })
  }
  function closeTask() {
    setExecution(undefined)
    requestAnimationFrame(() => {
      const button = taskTrigger.current
      if (button?.isConnected && button.getClientRects().length) button.focus({ preventScroll: true })
      else composer.current?.focus({ preventScroll: true })
    })
  }
  function completeTask(result: TaskCompletion, goal: string) {
    if (!execution || !current || execution.conversation !== current.id) return
    const answered = result.conversation
    const parent = current.id
    setConversations(previous => previous?.map(session => {
      if (session.id !== parent) return session
      if (answered?.id === session.id) return answered
      if (result.status !== "saved" || execution.action !== "apply") return session
      return { ...session, messages: session.messages.map(item => item.turnId !== execution.turn || !item.review ? item : {
        ...item, review: recordReviewDecision(item.review, execution.finding.id, "accepted", result.decision),
      }) }
    }))
    if (result.status === "saved") {
      if (result.update) onRevision(result.update)
      if (result.problem || !result.update) {
        const message = [
          result.problem && taskText("savedWithoutCheck"),
          result.problem && planText(taskErrors[result.problem]),
          result.problem && result.pence !== undefined && planText("charge", {
            cost: format.number(result.pence / 100, { style: "currency", currency: "GBP" }),
          }),
          !result.update && taskText("refresh"),
        ].filter(Boolean).join(" ")
        setInterruption({ session: parent, revision: result.decision.revision ?? revision, message })
      } else setInterruption(undefined)
    } else if (execution.action === "recheck") setInterruption(undefined)
    if (execution.action === "repair" && goal.trim() && goal.trim() === text && !activeModel) {
      setDrafts(previous => ({ ...previous, [parent]: "" }))
    }
    setExecution(undefined)
    setSearch("")
    setSearching(false)
    setModelMode(false)
    setAttackSession(undefined)
    setReviewTurn(undefined)
  }
  if (canRepair && current) actions.push({
    id: "repair", icon: WandSparkles, group: actionText("reviewGroup"), label: taskText("title"),
    description: taskText("description"), keywords: "resolve contradictions agent task исправить противоречия согласовать правки",
    disabled: !saved, hint: actionText("unsaved"), run: () => openTask({
      action: "repair", initial: task === "question" ? input : "",
    }),
  })
  function openPlan(library = false) {
    if (!current || !agentTarget || busy || !saved) return
    closeSearch()
    setStarting(undefined)
    setReviewTurn(undefined)
    setPlanning({ session: current.id, initial: modelDraft?.question ?? draft, fromModel: !!activeModel, library })
  }
  const planOpen = !!(agentTarget && planning && current?.id === planning.session && !restoring)
  const reuse = useCitationLookup({
    source, conversation: current?.id, revision, document: confirmed.draft, model: modelDraft, prompt: composer,
    available: inspectorOpen && saved && !documentPending && !hidden && !restoring && !starting && !busy && !planOpen &&
      !execution && !showSources && !simulation && !memory && !activityOpen && task === "question" &&
      (!activeModel || (activeModel.fields.includes("clause") && modelDraft?.field !== "document")),
    attachment: activeModel ? modelDraft?.attachment : attachment,
    passages: activeModel ? modelDraft?.passages : passages,
    local: addLocalReference,
  })
  const quoteTarget = useRef<QuoteTarget>(null)
  const handled = useRef<SheetQuote>(null)
  useLayoutEffect(() => {
    if (starting && (hidden || !inspectorOpen || restoring)) setStarting(undefined)
  }, [hidden, inspectorOpen, restoring, starting])
  useLayoutEffect(() => {
    if (!sheetQuote) {
      handled.current = null
      return
    }
    if (handled.current === sheetQuote) return
    // Only the initial load may defer an action. Never replay it after a
    // failed load, a history restoration or navigation to a different task.
    if (!conversations && !restoring && problem !== "loadFailed" && saved && sheetQuote.revision === revision) return
    handled.current = sheetQuote
    if (problem === "loadFailed") return finishQuote("quoteLoadFailed")
    const available = current && saved && !restoring && !busy && !starting && !planOpen &&
      !execution && !simulation && !showSources && !memory && !activityOpen
    if (sheetQuote.action === "start") {
      if (!available || sheetQuote.revision !== revision) return finishQuote("quoteConflict")
      const result = resolveChatQuotes(confirmed.draft, revision, [sheetQuote.range])
      if (!result || result.quotes[0].text !== sheetQuote.text) return finishQuote("quoteInvalid")
      const item = { ...sheetQuote.range, label: result.passages[0].label, text: sheetQuote.text,
        basis: confirmed.draft.clauses[sheetQuote.range.clause] }
      setStarting({ quote: { revision, items: [item], destination: "local" } })
      return finishQuote("start")
    }
    if (activeModel && !activeModel.fields.includes("clause")) return finishQuote("quotePermission")
    if (activeModel ? modelDraft?.attachment || modelDraft?.field === "document" : attachment) return finishQuote("quoteScopeConflict")
    finishQuote(available && !searching && task === "question" && quoteTarget.current ?
      quoteTarget.current({ ...sheetQuote, ask: sheetQuote.action === "ask" }) : "quoteConflict")
  })
  if (agentTarget && current) actions.push({
    id: "plan", icon: ListOrdered, group: actionText("reviewGroup"), label: planText("open"),
    description: planText("description"), keywords: "review plan orchestrator cost план проверки оркестратор цена",
    disabled: !saved, hint: actionText("unsaved"), run: () => openPlan(),
  }, {
    id: "playbooks", icon: BookOpen, group: actionText("reviewGroup"), label: playbookText("open"),
    description: playbookText("tool"), keywords: "playbook reusable review rules сценарии агента правила риска",
    disabled: !saved, hint: actionText("unsaved"), run: () => openPlan(true),
  })
  const fullSearch = workspaceActions.find(action => action.id === "search")
  for (const action of workspaceActions) {
    if (action.id === "chat") continue
    // Only the full-page destination needs to wait for autosave. The local
    // picker searches other agreements and must never fall back to a chat send.
    actions.push(action.id === "search" && current && agentTarget
      ? { ...action, disabled: false, hint: undefined, run: () => setActivity({ session: current.id, action: "wording" }) }
      : action)
  }
  const availableActions = new Map(actions.filter(action => !action.disabled).map(action => [action.id, action]))
  const shortcuts = [canReview ? "review" : "overview", "repair", "map", canEdit ? "edit" : "checks"]
    .flatMap(key => availableActions.get(key) ?? [])
  const lastLocal = !activeModel && !current?.messages.at(-1)?.plan && !current?.messages.at(-1)?.usage ? current?.messages.at(-2) : undefined
  const input = modelDraft?.question ?? (text || (lastLocal?.role === "user" ? lastLocal.text : ""))
  const lookup = agentTarget && localLookup(input)
  const directLookup: ChatLookup | undefined = !activeModel && !included?.length && !quoting && text
    ? agentTarget && availableActions.has("search") && asksForWording(text) ? { action: "wording" } : lookup
    : undefined
  const questionTool = availableActions.get("draftingQuestions")
  if (lookup?.action === "questions" && questionTool && current) {
    availableActions.set(lookup.scope + "Questions", {
      ...questionTool, label: t("questions." + lookup.scope), run: () => setActivity({ session: current.id, ...lookup }),
    })
  }
  const localPicker = !activeModel && editor && contractHref && saved && !documentPending && inspectorOpen && !hidden && !busy && !reuse.loading
  if (localPicker) {
    for (const id of ["facts", "rules"] as const) {
      const label = t(id + ".title")
      availableActions.set(id, { id, label, description: label, group: t("picker.title"),
        icon: id === "facts" ? NotebookText : BookOpenCheck, run: () => openLocalLookup.current?.(id) })
    }
  }
  const suggested = !busy && !searching && task === "question" && input.trim()
    ? !activeModel && quoting ? suggestedChatActions(input, new Set(["facts", "rules"])) :
      lookup ? [lookup.scope + (lookup.action === "activity" ? "Activity" : "Questions")] :
        suggestedChatActions(input, new Set(availableActions.keys())) : []
  const suggestionKey = [current?.id, activeModel ? "model" : "local", ...suggested].join(":")
  const suggestions = dismissed === suggestionKey ? [] : suggested.flatMap(key => availableActions.get(key) ?? [])
  const prompts = [
    { icon: TextQuote, text: t("quoteClause"), available: Boolean(attachedId) },
    { icon: Link2, text: t("showLinks"), available: Boolean(attachedId) },
    { icon: FileCheck2, text: t("showChecks"), available: true },
  ]

  const visit = useEffectEvent(() => {
    if (!window.location.hash.startsWith("#chat?")) {
      setDestination(undefined)
      return
    }
    // Leave active tasks and unsent session names intact during in-page navigation.
    if (busy || starting || planning || execution || simulation || showSources || memory || activityOpen) return
    followTask.current = true
    setProblem(undefined)
    setRestoring(true)
    setAttempt(value => value + 1)
  })
  useEffect(() => {
    const follow = () => visit()
    window.addEventListener("hashchange", follow)
    return () => window.removeEventListener("hashchange", follow)
  }, [])

  useEffect(() => {
    const request = new AbortController()
    pendingList.current = request
    void source.list(request.signal).then(result => {
      if (request.signal.aborted) return
      setConversations(result)
      const target = followTask.current ? taskDestination(window.location.hash, result) : undefined
      followTask.current = false
      if (target !== undefined) {
        if (target && "simulation" in target) {
          if (modelOptions?.simulation && contractHref) {
            setDestination(undefined)
            setSimulation({ conversation: target.session, linkedId: target.simulation })
          } else setDestination(null)
        } else setDestination(target)
        setReviewTurn(undefined)
        setSearch("")
        setSearching(false)
      }
      setSelection(previous => target?.session ?? (result.some(conversation => conversation.id === previous) ? previous : result[0]?.id))
      setRestoring(false)
    }).catch(() => {
      if (request.signal.aborted) return
      setConversations(undefined)
      setProblem("loadFailed")
      setRestoring(false)
    })
    return () => {
      request.abort()
      if (pendingList.current === request) pendingList.current = null
    }
  }, [source, attempt, modelOptions?.simulation, contractHref])

  useEffect(() => {
    function hide(event: PageTransitionEvent) {
      if (!event.persisted) return
      pending.current?.abort()
      pending.current = null
      pendingList.current?.abort()
      flushSync(() => {
        setRestoring(true)
        setPrivateFindings({})
        setExecution(undefined)
        setInterruption(undefined)
        setPlanning(undefined)
        setMemory(undefined)
        setActivity(undefined)
        setSimulation(undefined)
        setBusy(false)
        setProblem(undefined)
      })
    }
    function resume(event: PageTransitionEvent) {
      if (event.persisted) setAttempt(previous => previous + 1)
    }
    window.addEventListener("pagehide", hide)
    window.addEventListener("pageshow", resume)
    return () => {
      pending.current?.abort()
      window.removeEventListener("pagehide", hide)
      window.removeEventListener("pageshow", resume)
    }
  }, [])
  useEffect(() => {
    const messages = transcript.current
    if (!messages?.getClientRects().length || messages.querySelector(".agent-review")) return
    const last = messages.lastElementChild
    if (last?.querySelector("[data-agreement-review], [data-plan-answer], [data-quote-source]")) {
      messages.scrollTop += last.getBoundingClientRect().top - messages.getBoundingClientRect().top - 8
    } else messages.scrollTop = messages.scrollHeight
  }, [current?.messages.length, selection, planOpen])

  useEffect(() => {
    if (!destination || selection !== destination.session) return
    const frame = requestAnimationFrame(() => {
      const messages = transcript.current
      const marker = messages?.querySelector<HTMLElement>("[data-task-selected]")
      if (!messages?.getClientRects().length || !marker) return
      const result = marker.closest<HTMLDetailsElement>("details[data-plan-result]")
      if (result) result.open = true
      marker.focus({ preventScroll: true })
      messages.scrollTop += (result ?? marker).getBoundingClientRect().top - messages.getBoundingClientRect().top - 8
    })
    return () => cancelAnimationFrame(frame)
  }, [destination, selection])

  function prepareRequest() {
    const request = new AbortController()
    pending.current = request
    setBusy(true)
    setProblem(undefined)
    return request
  }

  function finishRequest(request: AbortController) {
    if (pending.current !== request || request.signal.aborted) return
    pending.current = null
    setBusy(false)
  }

  function selectConversation(id: string, quote?: QuoteSet) {
    if (current) {
      const unfinished = activeModel ? task !== "question" || modelDraft?.question || modelDraft?.attachment || modelDraft?.passages :
        draft || attachment || passages
      if (unfinished) draftModes.current.set(current.id, attacking ? "attack" : activeModel ? "model" : "local")
      else draftModes.current.delete(current.id)
    }
    const mode = quote ? "local" : draftModes.current.get(id)
    setModelMode(mode ? mode !== "local" : modelMode)
    setSelection(id)
    setDestination(undefined)
    setAttackSession(mode === "attack" ? id : undefined)
    setReviewTurn(undefined)
    setSearch("")
    setSearching(false)
    setStarting(undefined)
    setProblem(undefined)
  }

  function created(session: Conversation) {
    const quote = starting?.quote
    setConversations(previous => [...(previous ?? []).filter(item => item.id !== session.id), session])
    if (quote) setLocalQuotes(previous => ({ ...previous, [session.id]: quote }))
    selectConversation(session.id, quote)
    requestAnimationFrame(() => composer.current?.focus())
  }

  async function decide(turn: string, edit: AgentEdit, status: AgentDecision["status"], reason?: string) {
    if (!canDecide || !current || busy || pending.current) return false
    const request = prepareRequest()
    try {
      const result = await confirmAgentDecision(agentTarget, {
        conversation: current.id, revision, turn, edit: edit.id, status, ...(reason && { reason }),
      })
      if (request.signal.aborted) return false
      if (result.status !== "saved") {
        setDecisionProblem({ id: edit.id, status: result.status })
        return false
      }
      setDecisionProblem(undefined)
      setConversations(previous => previous?.map(session => session.id !== current.id ? session : {
        ...session, messages: session.messages.map(item => item.turnId !== turn ? item : {
          ...item, edits: item.edits?.map(change => change.id !== edit.id ? change : {
            ...change, status, proposalNumber: result.number, appliedRevision: result.revision ?? undefined,
          }),
        }),
      }))
      if (result.update) onRevision(result.update)
      return true
    } catch {
      if (!request.signal.aborted) setDecisionProblem({ id: edit.id, status: "unavailable" })
      return false
    } finally {
      finishRequest(request)
    }
  }

  async function decideReview(turn: string, finding: string, status: ReviewDecision["status"], reason?: string):
    Promise<ReviewDecisionResult["status"]> {
    if (!canDecide || !current || busy || pending.current) return "unavailable"
    const request = prepareRequest()
    try {
      const result = await confirmReviewDecision(agentTarget, {
        conversation: current.id, turn, finding, revision, status, ...(reason && { reason }),
      })
      if (request.signal.aborted) return "unavailable"
      if (result.status !== "saved") return result.status
      setConversations(previous => previous?.map(session => session.id !== current.id ? session : {
        ...session, messages: session.messages.map(item => item.turnId !== turn || !item.review ? item : {
          ...item, review: recordReviewDecision(item.review, finding, status, result),
        }),
      }))
      if (result.update) onRevision(result.update)
      return "saved"
    } catch {
      return "unavailable"
    } finally {
      finishRequest(request)
    }
  }

  async function send() {
    if (!current || !text || outdated || pending.current || reuse.loading) return
    if (directLookup) return setActivity({ session: current.id, ...directLookup })
    const request = prepareRequest()
    try {
      const prior = submissions.current.get(current.id)
      // Reconfirming the same historical ranges after a lost reply still refers
      // to the original turn. The latest head is a guard, not the quoted source.
      const identity = JSON.stringify([text, localQuestion.revision, attachedId, clauses, localQuestion.quotes])
      const id = prior?.identity === identity ? prior.id : crypto.randomUUID()
      submissions.current.set(current.id, { id, identity })
      const updated = await source.send({ conversation: current.id, ...localQuestion, id }, request.signal)
      if (request.signal.aborted) return
      if (updated.id !== current.id) throw Error("unexpected_conversation")
      submissions.current.delete(current.id)
      setAttachments(previous => ({ ...previous, [current.id]: nextAttachment(attachment) }))
      changeLocalQuotes(nextQuotes(passages))
      setSearch("")
      setSearching(false)
      setReviewTurn(undefined)
      setConversations(previous => previous?.map(conversation => conversation.id === current.id ? updated : conversation))
      setDrafts(previous => ({ ...previous, [current.id]: "" }))
      requestAnimationFrame(() => composer.current?.focus())
    } catch {
      if (!request.signal.aborted) setProblem("sendFailed")
    } finally {
      finishRequest(request)
    }
  }

  function renderMessage(message: ChatMessage) {
    return <>
      {destination && destination.session === current?.id && message.id === destination.turn + "-answer" && <span data-task-selected={destination.turn}
        className="chat-task-marker" tabIndex={-1}>
        <ClipboardList size={14} aria-hidden="true" />{centre("selectedTurn")}
      </span>}
      <p className="document-chat-speaker">
        {message.usage ? <>{message.usage.model} · {t("revision", { revision: message.usage.revision })}</> :
          t(message.role === "user" ? "you" : "assistant")}
      </p>
      {message.research && <strong>{researchT("preliminary", { ids: message.research.sources.join(", ") })}</strong>}
      {message.review?.task?.kind === "repair" && <TaskProgress stage="repair" />}
      {current && message.review?.task?.kind === "recheck" &&
        <TaskOutcome message={message} messages={current.messages} revision={revision} />}
      {message.review && message.usage && message.turnId
        ? <AgreementReview review={message.review} checked={message.usage.revision} summary={message.text} revision={revision}
          canDecide={canDecide} busy={busy} browse={browse}
          followUp={canRepair && current ? finding => <TaskFollowUp message={message} messages={current.messages}
            finding={finding} revision={revision} disabled={busy || !canDecide} open={openTask} /> : undefined}
          simulate={canSimulate && current ? seed => setSimulation({ conversation: current.id, seed }) : undefined}
          reuse={canReview && !attacking ? setup => startAttack({ setup, turn: message.turnId! }) : undefined}
          decide={(finding, status, reason) => decideReview(message.turnId!, finding, status, reason)} />
        : <p className="whitespace-pre-wrap wrap-anywhere">{message.text}</p>}
      {message.edits?.length === 0 && <p className="document-chat-speaker">{modelT("noEdits")}</p>}
      {!!message.edits?.length && message.turnId && (reviewTurn === message.turnId
        ? <AgentReview editor={editor} message={message} edits={message.edits} close={backToChat} online={Boolean(onlineResearch)}
          initialSearch={message.edits.some(edit => matchesEdit(edit, needle)) ? search : ""}
          busy={busy} canDecide={canDecide} revision={revision} showReview={showReview} revealSheet={revealSheet}
          problem={decisionProblem} decide={(edit, status, reason) => decide(message.turnId!, edit, status, reason)} />
        : <ReviewLink edits={message.edits} busy={busy}
        trigger={node => {
          if (node) reviewLinks.current.set(message.turnId!, node)
          else reviewLinks.current.delete(message.turnId!)
        }}
        open={() => setReviewTurn(message.turnId)} />)}
      {message.research && <ResearchEvidence snapshot={message.research} online={Boolean(onlineResearch)} />}
      {message.passages?.map((passage, index) => <div key={[passage.revision, passage.clause, passage.range?.from, passage.range?.to].join(":")}
        role="group" aria-label={citations.labels.get(passage)} className="grid min-w-0 max-w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-1"
        onKeyDown={event => {
          if (event.key !== "Escape" || !searchInput.current) return
          event.preventDefault()
          event.stopPropagation()
          searchInput.current.focus()
        }}>
        <Button type="button" size="sm" variant="outline" className="min-w-0"
          data-quote-source={passage.range && !message.usage ? "" : undefined}
          data-search-citation={citations.hits.has(passage) ? "" : undefined}
          onClick={event => browse(passage, event.currentTarget)}>
          <ArrowUpRight aria-hidden="true" /><span className="min-w-0 text-balance wrap-anywhere">{citations.labels.get(passage)}</span>
        </Button>
        {reuse.control(message.id, passage, index)}
      </div>)}
      {message.usage && <RequestDetails label={t("details")}>
        <p>{message.usage.provider} · {message.review?.attack ? attackT("action") : message.review ? reviewT("action") :
          message.research ? researchT("action") : message.edits ? modelT("agent") : modelT(message.usage.purpose)} · {modelT(message.usage.depth)}</p>
        <time dateTime={message.usage.createdAt}>{format.dateTime(new Date(message.usage.createdAt),
          { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" })} UTC</time>
        <p>{message.passages?.[0]?.selection ? t("selectionCount", { count: message.passages.length }) :
          message.passages?.some(item => item.range) ? t("quotedWording") : modelT(message.usage.field)}{message.usage.historyCount > 0 &&
          " · " + modelT("historyCount", { count: message.usage.historyCount })}</p>
        {(message.usage.wholeSelection ?? (message.passages?.[0]?.selection && message.usage.fields.includes("document"))) &&
          <p>{t("wholeSelection")}</p>}
        <p>{modelT("usage", { input: message.usage.inputTokens, output: message.usage.outputTokens,
          cost: format.number(message.usage.pence / 100, { style: "currency", currency: "GBP" }) })}</p>
      </RequestDetails>}
    </>
  }

  return <section hidden={hidden} className="document-chat" aria-label={t("tab")}>
    {canSimulate && modelOptions && contractHref && current && simulation?.conversation === current.id && !hidden &&
      <DisputeSimulation options={modelOptions} contractHref={contractHref} conversation={current.id} revision={revision}
        saved={saved} clause={clause} seed={simulation.seed} linkedId={simulation.linkedId} close={() => setSimulation(undefined)} />}
    {showSources && agentTarget && !restoring &&
      <div className="chat-sources-pane">
        <ChatSources target={agentTarget} online={Boolean(onlineResearch)} close={closeSources} />
      </div>}
    {memory && memory.session === current?.id && modelOptions && extractMemory && manageMemory &&
      <SmartMemory options={modelOptions} manage={manageMemory} extract={extractMemory} hidden={hidden}
        initial={memory.message} revision={revision} saved={saved}
        changed={memoryChanged} close={() => {
          setMemory(undefined)
          requestAnimationFrame(() => memoryButton.current?.focus({ preventScroll: true }))
        }} />}
    {planOpen && planning && agentTarget && current &&
      <ChatReviewPlan key={current.id} browse={browse} monitor={monitor} onRevision={onRevision} hidden={hidden} initial={planning.initial} library={planning.library} target={agentTarget} revision={revision}
        actorId={actorId} session={current.isDefault ? t("defaultSession") : current.name}
        conversation={current.id} options={modelOptions} initialRole={protectedRole(confirmed.briefRole)} saved={saved}
        document={confirmed} clauseId={clause?.id} manageMemory={manageMemory} negotiation={negotiation} choice={planning.choice}
        onNegotiation={(id, finding) => setPrivateFindings(previous => ({ ...previous, [id]: finding }))}
        update={session => setConversations(previous => previous?.map(item => item.id === session.id ? session : item))}
        close={(submitted, keepDraft) => {
          if (submitted && !planning.choice) {
            if (!keepDraft && !planning.fromModel && draft === planning.initial) setDrafts(previous => ({ ...previous, [current.id]: "" }))
            setModelMode(false)
            setAttackSession(undefined)
          }
          setPlanning(undefined)
          requestAnimationFrame(() => planButton.current?.focus({ preventScroll: true }))
        }} />}
    {execution && execution.conversation === current?.id && agentTarget && modelOptions && !restoring &&
      <AgentTaskPane entry={execution} options={modelOptions} target={agentTarget} current={revision}
        saved={saved && !hidden && canRepair} close={closeTask} complete={completeTask} />}
    {activityOpen && activity?.action === "wording" && agentTarget && <ChatWording key={activity.session + ":" + revision}
      load={source.wording} target={agentTarget} conversation={activity.session} current={confirmed} documentPending={documentPending}
      agreementLabel={agreementLabel}
      quotes={activeModel || outdated ? undefined : passages} close={closeLookup} fullSearch={fullSearch} />}
    {activityOpen && activity && activity.action !== "wording" && agentTarget && <ChatActivity key={activity.session} load={source.lookup} action={activity.action}
      organisationId={agentTarget.organisationId} conversation={activity.session} scope={activity.scope} revision={revision}
      close={closeLookup} />}
    <div className="document-chat-thread" hidden={showSources || !!memory || planOpen || !!execution || activityOpen} data-starting={starting ? "" : undefined}
      data-empty-review={current && !current.messages.length &&
        (modelDraft?.research || modelDraft?.consistency || modelDraft?.passages || (!activeModel && quoting) ||
          ((activeModel ? modelDraft?.attachment : attachment)?.items.length ?? 0) > 1) ? true : undefined}>
      {(!conversations || restoring) && (problem === "loadFailed" ? <div>
        <p role="alert">{t("loadFailed")}</p>
        <Button size="sm" variant="outline" onClick={() => { setProblem(undefined); setAttempt(value => value + 1) }}>{t("retry")}</Button>
      </div> : <p role="status">{t("loading")}</p>)}
      {conversations && !restoring && <>
        <div className="chat-session-bar">
          <div className="chat-session-actions">
            {conversations.length > 0 && <label className="grid flex-1 min-w-0 gap-1">
              <span className="sr-only">{t("session")}</span>
              <select title={current?.isDefault ? t("defaultSession") : current?.name} value={selection} disabled={busy}
                onChange={event => selectConversation(event.target.value)}>
                {conversations.map(conversation => <option key={conversation.id} value={conversation.id}>
                  {conversation.isDefault ? t("defaultSession") : conversation.name}
                </option>)}
              </select>
            </label>}
            {current && current.messages.length > 0 && <Button ref={searchButton} type="button" size="icon-sm" variant="ghost"
              aria-expanded={searching} aria-label={t("search")} title={t("search")} onClick={() => {
                if (searching) closeSearch()
                else setSearching(true)
              }}><Search aria-hidden="true" /></Button>}
            {agentTarget && <a data-task-centre-link="" className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
              href={`/workspace/${agentTarget.organisationId}/tasks`} target="_blank" rel="noreferrer"
              aria-label={centre("title")} title={centre("title")}>
              <ClipboardList aria-hidden="true" />
            </a>}
            {agentTarget && <Button ref={sourcesButton} variant="ghost" size="icon-sm" type="button"
              aria-label={sourcesT("title")} title={sourcesT("title")}
              aria-expanded={showSources} disabled={busy} onClick={() => setShowSources(true)}>
              <BookOpen aria-hidden="true" />
            </Button>}
            <Button size={conversations.length ? "icon-sm" : "sm"} variant="ghost" disabled={busy}
              aria-label={t("newSession")} title={t("newSession")} onClick={() => {
                setSearching(false)
                setSearch("")
                setStarting({})
              }}>
              <MessageSquarePlus aria-hidden="true" />{!conversations.length && t("newSession")}
            </Button>
            {focusLayout && <Button type="button" size={focusLayout.active ? "sm" : "icon-sm"} variant="ghost"
              aria-pressed={focusLayout.active} aria-label={t("focus")} title={t(focusLayout.active ? "restore" : "focus")} onClick={focusLayout.toggle}>
              {focusLayout.active ? <><PanelsLeftBottom data-icon="inline-start" aria-hidden="true" /><span>{t("restore")}</span></> :
                <Columns2 aria-hidden="true" />}
            </Button>}
          </div>
          {searching && <ChatSessionSearch query={search} input={searchInput} transcript={transcript}
            change={value => { setSearch(value); setReviewTurn(undefined) }} close={closeSearch} count={citations.hits.size} />}
        </div>
        {destination === null && <p role="status" data-task-unavailable="">{centre("unavailableTurn")}</p>}
        {starting && <ChatSessionForm quote={starting.quote} source={source} revision={revision} draft={confirmed.draft} saved={saved}
          created={created} cancel={() => {
            setStarting(undefined)
            requestAnimationFrame(() => (searchInput.current ?? composerArea.current?.querySelector("textarea"))?.focus())
          }} />}
        {current && <>
          {needle && !visible.length && <p role="status">{t("noMatches")}</p>}
          {interruption?.session === current.id && <div className="plan-history" role="alert" data-task-interrupted="">
            <strong>{planText("rev", { revision: interruption.revision })}</strong>
            <p>{interruption.message}</p>
            <Button type="button" variant="outline" size="sm" onClick={() => setInterruption(undefined)}>{taskText("dismiss")}</Button>
          </div>}
          <div className="chat-discussion">
            {!activeModel && !current.messages.length && !draft && !quoting && <div role="group" aria-label={t("assistant")} className="grid gap-2">
              <div className="chat-welcome">
                <h3>{actionText("start")}</h3>
              </div>
              <div className="chat-shortcuts">
                {shortcuts.map(({ id, icon: Icon, label, description, run }) =>
                  <button key={id} type="button" aria-label={label} disabled={busy} onClick={run}>
                    <Icon size={17} aria-hidden="true" />
                    <span>{label}<small>{description}</small></span>
                    <ChevronRight size={14} aria-hidden="true" />
                  </button>)}
              </div>
              <div className="chat-welcome chat-local-prompts">
                <h4>{t("localScope")}</h4>
                <p>{t("numberedExample")}</p>
              </div>
              {prompts.filter(prompt => prompt.available).map(({ icon: Icon, text }) =>
                <Button key={text} type="button" variant="outline" size="sm" disabled={busy}
                  className="h-auto min-h-9 justify-start whitespace-normal text-left" onClick={() => {
                    setDrafts(previous => ({ ...previous, [current.id]: text }))
                    composer.current?.focus()
                  }}>
                  <Icon data-icon="inline-start" aria-hidden="true" />{text}
                </Button>)}
            </div>}
            <ol ref={transcript} className="document-chat-messages" aria-label={t("messages")} aria-live="polite">
              {groupPlanTurns(current.messages, visible, groups).map(({ message, group, priorGoals }) => <li key={message.id} data-author={message.role}>
                {group ? <ChatPlanAnswer group={group} priorGoals={priorGoals} negotiation={group.map(item => privateFindings[item.plan!.id]).find(Boolean)}
                  dismiss={() => setPrivateFindings(previous => {
                    const next = { ...previous }
                    for (const item of group) delete next[item.plan!.id]
                    return next
                  })} revision={revision} browse={browse} render={renderMessage}>
                  {latest && latest.latest.id === message.plan!.id && agentTarget && canDecide && !busy &&
                    <ReviewFollowUp key={latest.after} previous={latest} target={agentTarget} conversation={current.id}
                      revise={choice => {
                        closeSearch()
                        setReviewTurn(undefined)
                        setPlanning({ session: current.id, initial: latest.goal, fromModel: false, choice })
                      }} />}
                </ChatPlanAnswer> : renderMessage(message)}
              </li>)}
            </ol>
          </div>
          <div ref={composerArea} className="chat-compose-area">
            {suggestions.length > 0 && <div className="chat-suggestions" role="group" aria-label={actionText("suggested")}>
              {suggestions.map(({ id, label, run, icon: Icon }) =>
                <Button variant="ghost" type="button" size="sm" key={id} onClick={run}>
                  <Icon data-icon="inline-start" aria-hidden="true" />{label}
                </Button>)}
              <Button type="button" variant="ghost" size="icon-sm" aria-label={actionText("dismiss")}
                onClick={() => setDismissed(suggestionKey)}><X aria-hidden="true" /></Button>
            </div>}
            <div className="chat-mode-bar">
              {monitor.watch && <WatchShortcut watch={monitor.watch} revision={revision} disabled={busy || !saved}
                open={() => openPlan(true)} />}
              {agentTarget && <Button ref={planButton} size="sm" variant="ghost" data-plan-open="" type="button"
                disabled={busy || !saved} aria-label={planText("open")} title={saved ? planText("open") : actionText("unsaved")}
                onClick={() => openPlan()}>
                <ListOrdered data-icon="inline-start" aria-hidden="true" /><span>{planText("open")}</span>
              </Button>}
              <ChatTools actions={actions} label={modelOptions ? t("tools") : actionText("localTools")}
                placeholder={actionText("find")} empty={actionText("empty")} close={actionText("close")} disabled={busy} />
              {modelOptions && extractMemory && manageMemory && <Button type="button" variant="ghost" size="sm"
                ref={memoryButton} data-smart-open="" disabled={busy || !saved} aria-label={memoryT("open")}
                title={saved ? memoryT("title") : modelT("saveFirst")}
                onClick={openMemory}>
                <Brain data-icon="inline-start" aria-hidden="true" /><span>{memoryT("open")}</span>
              </Button>}
              {modelOptions && (activeModel ? <Button size="sm" variant="ghost" type="button" aria-label={modelT("back")} title={modelT("back")}
                disabled={busy} onClick={() => {
                  setAttackSession(undefined)
                  setModelMode(false)
                  requestAnimationFrame(() => composer.current?.focus())
                }}>
                <ArrowLeft data-icon="inline-start" aria-hidden="true" /><span>{t("local")}</span>
              </Button> : <Button size="sm" variant="outline" type="button" disabled={busy} onClick={() => chooseTask("question")}>
                <span>{questionLabel}</span>
              </Button>)}
            </div>
            {task !== "question" && <div className="chat-current-task">{taskLabel[task]}</div>}
            {activeModel && modelDraft ? <ModelQuestionPanel key={current.id + ":" + task}
              citationTarget={reuse.modelTarget} loadingCitation={reuse.loading} loadRevision={loadRevision}
              contractHref={hidden ? undefined : contractHref}
              localDraft={draft} editor={editor} document={confirmed.draft} browse={browse} quoteTarget={quoteTarget}
              options={activeModel} revision={revision} clause={clause} documentPending={documentPending}
              canResearch={canResearch} canReview={canReview} assessment={assessment}
              conversation={current.id} saved={saved} resumed={current.messages.some(message => message.usage)} pending={busy} setPending={setBusy}
              returnToQuestion={purpose => chooseTask("question", purpose)}
              draft={modelDraft} update={value => {
                setDismissed(undefined)
                if (value.agent && value.interruption) {
                  const parked = parkedQuestions.current.get(current.id)
                  if (parked?.attachment || parked?.passages) parkedQuestions.current.set(current.id, clearModelSources(parked, "parked"))
                }
                if (attacking) setAttackDrafts(previous => ({ ...previous, [current.id]: value }))
                else setModelDrafts(previous => ({ ...previous, [current.id]: value }))
              }}
              complete={session => {
                if (session.id !== current.id) return
                setConversations(previous => previous?.map(item => item.id === session.id ? session : item))
                if (attacking) {
                  setAttackDrafts(previous => ({ ...previous, [session.id]: undefined }))
                  setAttackSession(undefined)
                } else {
                  const pin = nextAttachment(modelDraft.attachment)
                  const passages = nextQuotes(modelDraft.passages)
                  const next: ModelDraft = resumeQuestion(session.id) ?? {
                    question: "", purpose: modelDraft.purpose, field: pin || passages ? "clause" : "question", passages,
                    attachment: pin,
                  }
                  setModelDrafts(previous => ({ ...previous, [session.id]: next }))
                }
                setSearch("")
                setSearching(false)
                const answer = session.messages.at(-1)
                setReviewTurn(answer?.edits?.length ? answer.turnId : undefined)
                if (!answer?.edits?.length && !answer?.review) requestAnimationFrame(() => transcript.current?.lastElementChild?.scrollIntoView({ block: "nearest" }))
              }} /> : <form className="document-chat-composer" onSubmit={event => { event.preventDefault(); void send() }}>
              {!attachment && <ChatQuotes key={current.id} editor={editor} document={confirmed.draft} revision={revision} saved={saved && !documentPending}
                destination="local" disabled={busy} quotes={passages} change={changeLocalQuotes} browse={browse} target={quoteTarget} prompt={composer} />}
              {!passages && <ChatClauseContext clause={clause} revision={revision} attachment={attachment} disabled={busy}
                browse={browse} latest={confirmed.draft} documentPending={documentPending}
                change={changeAttachment} />}
              {clauses && !draft && <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => {
                setDrafts(previous => ({ ...previous, [current.id]: t("compareClauses") }))
                composer.current?.focus()
              }}><TextQuote aria-hidden="true" />{t("compareClauses")}</Button>}
              {passages && !quoting && !directLookup && <p className="document-chat-speaker" role="status">{t("quoteNone")}</p>}
              {quoting && (!saved || documentPending ? <p role="status">{t("quoteUnsaved")}</p> : !confirmEarlier &&
                !draft && <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => {
                  setDrafts(previous => ({ ...previous, [current.id]: t(ranges.length === 1 ? "showQuote" : "compareQuotes") }))
                  composer.current?.focus()
                }}><TextQuote aria-hidden="true" />{t(ranges.length === 1 ? "showQuote" : "compareQuotes")}</Button>)}
              <label className="sr-only" htmlFor={messageId}>{t("message")}</label>
              <textarea id={messageId} ref={composer} value={draft} rows={3} maxLength={6000}
                placeholder={current.messages.length ? t("followUp") : t("message")} disabled={busy} onKeyDown={event => {
                  if (event.key !== "Enter" || !(event.ctrlKey || event.metaKey) || event.nativeEvent.isComposing) return
                  event.preventDefault()
                  event.currentTarget.form?.requestSubmit()
                }} onChange={event => {
                  const value = event.target.value
                  setDismissed(undefined)
                  setDrafts(previous => ({ ...previous, [current.id]: value }))
                }} />
              <div className="document-chat-actions">
                <ProcessingDetails conversation={current.id} {...localQuestion} text={outdated ? "" : text} lookup={directLookup} />
                <div className="chat-question-actions">
                  {localPicker && <ChatReferencePicker key={current.id + ":" + revision} lookupRef={openLocalLookup}
                      editor={editor} draft={confirmed.draft} revision={revision}
                      href={contractHref} prompt={composer} loadRevision={loadRevision}
                      local={{ conversation: current.id, facts: source.facts, rules: source.rules, schedules: source.schedules,
                        target: agentTarget, agreementLabel }}
                      attached={attachment} passages={passages} attach={addLocalReference} />}
                  <Button size="icon-sm" type="submit" aria-label={t("send")} aria-keyshortcuts="Control+Enter Meta+Enter"
                    title={t(directLookup?.action === "wording" ? "wording.title" : directLookup ? directLookup.action + "." + directLookup.scope : "send") + " (Ctrl/⌘ + Enter)"} disabled={busy || !text || outdated || reuse.loading}>
                    <ArrowUp aria-hidden="true" />
                  </Button>
                </div>
              </div>
              {busy && <p role="status">{t("working")}</p>}
            </form>}
          </div>
        </>}
        {problem && problem !== "loadFailed" && !(problem === "sendFailed" && (activeModel || outdated)) &&
          <p className="identity-error" role="alert">{t(problem)}</p>}
      </>}
    </div>
  </section>
}

function RequestDetails({ label, children }: { label: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(false)
  return <div className="document-chat-speaker">
    <button type="button" className="flex items-center gap-1" aria-expanded={open} onClick={() => setOpen(!open)}>
      {label}<ChevronDown className={open ? "size-3 rotate-180" : "size-3"} aria-hidden="true" />
    </button>
    {open && children}
  </div>
}
