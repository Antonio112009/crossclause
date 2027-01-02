// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useLayoutEffect, useMemo, useRef, useState } from "react"
import { ArrowLeft, BookOpen, CalendarClock, Check, ChevronRight, LoaderCircle, Sparkles, Square } from "lucide-react"
import { useFormatter, useLocale, useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { submitBackgroundTask } from "@/app/workspace/background-task"
import { BackgroundReceipt, BackgroundStart } from "./background-task"
import { scheduleEligible } from "@/lib/agent-schedule"
import { checkPlaybook, pauseAfterStep, type Playbook, type PlaybookInput } from "@/lib/agent-playbooks"
import { PlanSteps } from "./plan-steps"
import type { Monitor } from "./playbook-monitor"
import { PlaybookIntelligence, type IntelligenceAccess } from "./playbook-intelligence"
import type { ChatPassage } from "@/lib/document-conversation"
import { AgentPlaybooks } from "./agent-playbooks"
import { PlaybookConditions, PlaybookPauseNotice } from "./playbook-conditions"
import { ScheduleFromPlan } from "./schedule-editor"
import { ExactRequest } from "./plan-exact-request"
import { planWithModel, reviewFromChat } from "@/app/workspace/chat-review-plan"
import { attackProfiles, type AttackProfile } from "@/lib/contract-attack"
import type { ConfirmedDraft } from "@/lib/draft-save"
import type { RunContractTest, TestRef } from "@/lib/contract-tests"
import type { NegotiationFinding } from "@/lib/negotiation"
import type { PlanSimulationStage } from "@/lib/plan-simulation"
import { isPlanNegotiation, type PlanNegotiationInput } from "@/lib/plan-negotiation"
import { catalogue, checkpoint, continuedSteps, type ReviewCheckpoint, type RevisionChoice } from "@/lib/review-continuation"
import { excludedChecks } from "@/lib/adaptive-review"
import { ReviewFollowUp, RevisedCost } from "./review-follow-up"
import { clauseOutline } from "@/lib/clause-hierarchy"
import { excerpt, targetTitle } from "@/lib/contract"
import { researchTopics, suggestTopic, type ResearchTopic } from "@/lib/legal-research"
import { ResearchDisclosure, ResearchEvidence } from "./legal-research"
import { PlanMemory } from "./plan-memory"
import { PlanNegotiation } from "./plan-negotiation"
import { PlanSimulation } from "./plan-simulation"
import { basicChecks, specialistChecks, planKinds, type PlanAdvice, type PlanFailure, type PlanKind, type PlannerResponse,
  type PlanPreview, type PlanTarget, type ReviewPlanRequest } from "@/lib/chat-review-plan"
import { depthFor, modelFor, reasoningDepths, type ModelChatOptions, type ReasoningDepth } from "@/lib/model-chat"
import { suggestReviewSteps } from "@/lib/review-planner"
import type { Conversation } from "@/lib/document-conversation"
import "./chat-review-plan.css"

type Props = {
  initial: string
  monitor: Monitor
  onRevision: (next: ConfirmedDraft) => void
  library?: boolean
  browse: (passage: ChatPassage, trigger: HTMLButtonElement) => void
  hidden: boolean
  choice?: RevisionChoice
  document: ConfirmedDraft
  clauseId?: string
  manageMemory?: RunContractTest
  negotiation: boolean
  onNegotiation: (id: string, finding: NegotiationFinding) => void
  target: PlanTarget
  revision: number
  conversation: string
  actorId: string
  session: string
  options?: ModelChatOptions
  initialRole: ReviewPlanRequest["role"]
  saved: boolean
  update: (conversation: Conversation) => void
  close: (submitted: boolean, keepDraft?: boolean) => void
}

export { ExactRequest }

const messages = {
  researchScope: "researchScope", researchUnavailable: "researchUnavailable", invalidResearch: "invalidResearch",
  busy: "busy", denied: "denied", budget: "budget", size: "size", expired: "expired", invalidPlan: "invalidPlan", invalidReview: "invalidReview",
  duplicate: "duplicate", uncertain: "uncertain", unavailable: "unavailable", stale: "changed", order: "expired",
  withheld: "denied", reviewScope: "reviewScope", retention: "retention",
} as const
const local = (kind: PlanKind) => kind === "integrity" || kind === "scenarios" || kind === "memory"

export function ChatReviewPlan({ initial, library, hidden, browse, monitor, onRevision, choice, target, revision, conversation, actorId, session, options, saved, initialRole, update, close: finish,
  document: confirmed, clauseId, manageMemory, negotiation, onNegotiation }: Props) {
  const locale = useLocale() === "ru" ? "ru" : "en-GB"
  const t = useTranslations("reviewPlan")
  const pb = useTranslations("playbooks")
  const [repairing, setRepairing] = useState(false)
  const [assessing, setAssessing] = useState(false)
  const [browsing, setBrowsing] = useState(!!library)
  const [origin, setOrigin] = useState<Playbook>()
  const [acknowledged, setAcknowledged] = useState(false)
  const [paused, setPaused] = useState<ReturnType<typeof pauseAfterStep>>()
  const usedPlaybook = useRef(false)
  const close = (submitted: boolean) => finish(submitted, usedPlaybook.current)
  const modelText = useTranslations("modelChat")
  const attack = useTranslations("contractAttack")
  const legal = useTranslations("legalResearch")
  const simulation = useTranslations("simulation")
  const format = useFormatter()
  const cost = (value: number) => format.number(value / 100, { currency: "GBP", style: "currency" })
  const time = (date: string) => format.dateTime(new Date(date), { timeStyle: "medium" })
  const preset = modelFor("review", options?.routes)
  const { kinds, lawReady, researchRestricted, review: models, drafting: draftingModels } =
    catalogue(confirmed, options, !!manageMemory, negotiation)
  const allowed = kinds.includes("review")
  const [previous, setPrevious] = useState(choice?.previous)
  const [progress, setProgress] = useState<ReviewCheckpoint>()
  const [pause, setPause] = useState(false)
  const [noExtra, setNoExtra] = useState(false)
  const canAdvise = allowed && (!previous || options?.fields.includes("history"))
  const clauses = useMemo(() => {
    const draft = confirmed.draft
    const outline = clauseOutline(draft)
    return draft.order.map(id => ({
      id, number: String(outline.get(id)!.number), label: outline.get(id)!.number + ". " + targetTitle(id, draft.clauses),
      text: excerpt(draft.clauses[id], outline),
    }))
  }, [confirmed.draft])
  const checks = useMemo(() => checkPlaybook(origin?.rules ?? [], clauses), [origin, clauses])
  const needsReview = !acknowledged && checks.some(item => item.flagged)
  const interactiveRules = !!origin && (origin.pause !== "none" || !!checks.length)
  const [memory, setMemory] = useState<TestRef[]>([])
  const [incoming, setIncoming] = useState<PlanNegotiationInput>({ clause: clauseId ?? "", incoming: "", confirmed: false })
  const [issue, setIssue] = useState<string>()
  const [stage, setStage] = useState<PlanSimulationStage>()
  const auto = useRef(false)
  const [researchClause, setResearchClause] = useState(choice?.add?.clause ?? clauseId ?? "")
  const [topic, setTopic] = useState<ResearchTopic>()
  const draftingRoute = modelFor("drafting", options?.routes)
  const [researchRoute, setResearchRoute] = useState(draftingRoute)
  const [researchDepth, setResearchDepth] = useState(depthFor("drafting", options?.routes))
  const researcher = draftingModels.find(item => item.id === researchRoute)
  const suggest = (value: string) => {
    if (!previous) return suggestReviewSteps(value, allowed, kinds)
    const excluded = excludedChecks(value)
    const additions = value === previous.goal ? previous.offers.map(item => item.kind) : suggestReviewSteps(value, allowed, kinds)
    return continuedSteps(previous, kinds, additions).filter(kind => !excluded.includes(kind))
  }
  const [route, setRoute] = useState(preset)
  const model = models.find(m => m.id === route)
  const [depth, setDepth] = useState<ReasoningDepth>(depthFor("review", options?.routes))
  const [goal, setGoal] = useState(initial.trim() ? initial : t(allowed ? "defaultGoal" : "localGoal"))
  const selectedClause = clauses.find(item => item.id === researchClause)
  const subject = topic ?? suggestTopic(goal) ?? suggestTopic(selectedClause?.text ?? "") ?? suggestTopic(selectedClause?.label ?? "")
  const dispute = issue ?? goal
  const [role, setRole] = useState(previous?.latest.role ?? initialRole)
  const [profile, setProfile] = useState<AttackProfile>("difficult")
  const [steps, setSteps] = useState<PlanKind[]>(() => choice ?
    continuedSteps(choice.previous, kinds, choice.add ? [choice.add.kind] : []) : initial.trim() ? suggest(initial)
    : basicChecks.filter(kind => allowed || local(kind)))
  const [custom, setCustom] = useState(!!previous)
  const [advice, setAdvice] = useState<PlanAdvice[]>(choice?.add ? [choice.add] : [])
  const [adviceQuote, setAdviceQuote] = useState<Extract<PlannerResponse, { status: "preview" }>>()
  const [planningCost, setPlanningCost] = useState<number>()
  const [job, setJob] = useState<string>()
  const [queuing, setQueuing] = useState(false)
  const [quote, setQuote] = useState<PlanPreview>()
  const [scheduling, setScheduling] = useState(false)
  const [finished, setFinished] = useState<number[]>([])
  const [failure, setFailure] = useState<PlanFailure>()
  const [busy, setBusy] = useState(false)
  const [stopping, setStopping] = useState(false)
  const [updated, setUpdated] = useState("")
  const scroll = useRef<HTMLDivElement>(null)
  const live = useRef(false)
  const locked = useRef(false)
  const halted = useRef(false)
  const initialRevision = useRef(revision)
  const stale = !saved || revision !== initialRevision.current
  const review = steps.some(kind => !local(kind) && kind !== "research")
  const paid = review || steps.includes("research")
  const unavailable = [...new Set([...suggestReviewSteps(goal, true, specialistChecks), ...(previous?.pending ?? [])])]
    .filter(kind => !kinds.includes(kind) && !previous?.completed.includes(kind))
  const blockedTools = steps.some(kind => !kinds.includes(kind))
  const needsInput = steps.filter(kind =>
    (kind === "memory" && !memory.length) ||
    (kind === "research" && (!researcher || !subject || !selectedClause?.text.trim() ||
      (researchDepth !== "auto" && !researcher.reasoning))) ||
    (kind === "simulation" && (!dispute.trim() || dispute.length > 1500)) ||
    (kind === "negotiation" && !isPlanNegotiation(incoming)))
  const routeReady = allowed && model && (depth === "auto" || model.reasoning)
  const link = previous ? { after: previous.after } : {}
  const adviceRequest = { conversation, revision, goal, locale, route, depth, ...link } as const
  const request: ReviewPlanRequest = { conversation, revision, goal, locale, profile, role, steps, ...link,
    ...(review && { route, depth }), ...(steps.includes("memory") && { memory }),
    ...(steps.includes("negotiation") && { negotiation: incoming }),
    ...(steps.includes("simulation") && { issue: dispute }),
    ...(steps.includes("research") && subject && {
      research: { clause: researchClause, topic: subject, route: researchRoute, depth: researchDepth },
    }),
  }
  const available = [...steps, ...planKinds.filter(kind => kinds.includes(kind) && !steps.includes(kind) &&
    !previous?.completed.includes(kind))]
  const interactive = steps.includes("simulation") || steps.includes("negotiation")
  const guided = pause && steps.length > 1
  const running = !!quote && busy && !queuing
  const spent = finished.reduce((sum, pence) => sum + pence, 0)
  const settled = (quote?.priorPence ?? 0) + spent + (failure?.pence ?? stage?.pence ?? 0)
  const flight = running ? (stage ? stage.preview.calls.reduce((sum, call) => sum + call.maxPence, 0)
    : quote.quotes[finished.length]?.maxPence ?? 0) : 0
  const remaining = quote ? Math.max(0, quote.maxPence - quote.quotes.slice(0, finished.length)
    .reduce((sum, check) => sum + check.maxPence, 0) - (stage?.pence ?? 0) - flight) : 0
  const problem = (previous || progress) && !stale && failure?.status === "stale" ? "interrupted" :
    failure && messages[failure.status as keyof typeof messages]
  const names = (list: PlanKind[]) => list.map(kind => t("kind." + kind)).join(", ")
  const kept = previous?.pending.filter(kind => steps.includes(kind)) ?? []
  const removed = previous?.pending.filter(kind => !steps.includes(kind)) ?? []
  const added = previous ? steps.filter(kind => !previous.pending.includes(kind)) : []
  const seen = useRef(new Set<PlanKind>())

  // Leaving the panel stops only the foreground loop. A confirmed server
  // submission is independent of this component's lifetime.
  useLayoutEffect(() => {
    live.current = true
    const stop = () => { halted.current = true }
    window.addEventListener("pagehide", stop)
    return () => {
      live.current = false
      stop()
      window.removeEventListener("pagehide", stop)
    }
  }, [])
  // Inspecting a clause should preserve a draft, never an authority to run.
  // Closing a busy panel lets an already dispatched step settle on the server.
  useLayoutEffect(() => {
    if (!hidden) return
    if (busy || finished.length || stage || job) {
      halted.current = true
      finish(false)
      return
    }
    setScheduling(false)
    setQuote(undefined)
    setAdviceQuote(undefined)
  }, [hidden, busy, finished.length, stage, job, finish])
  // Stop can see the previous busy render after perform() has returned.
  // In that case no request is left to close the plan on settlement.
  useLayoutEffect(() => {
    if (stopping && !busy && !failure && !stale && !hidden && (finished.length || stage)) {
      finish(finished.length > 0, usedPlaybook.current)
    }
  }, [stopping, busy, failure, stale, hidden, finished.length, stage, finish])
  useLayoutEffect(() => {
    if (stale) {
      halted.current = true
      setAdviceQuote(undefined)
      setFailure({ status: "stale" })
    }
  }, [stale])
  useLayoutEffect(() => {
    if (quote && finished.length) scroll.current?.querySelector('[data-plan-offers], [data-current="true"]')?.scrollIntoView({ block: "nearest" })
    else if (scroll.current) scroll.current.scrollTop = 0
  }, [quote, adviceQuote, finished.length, busy])

  function select(chosen: PlanKind[]) {
    setSteps(chosen)
    setCustom(true)
    setFailure(undefined)
  }
  function reset() {
    setPaused(undefined)
    setScheduling(false)
    setFailure(undefined)
    setQuote(undefined)
    setAdviceQuote(undefined)
    setFinished([])
    setStage(undefined)
    setProgress(undefined)
    setNoExtra(false)
    setStopping(false)
    halted.current = false
  }
  function applyPlaybook(item: Playbook) {
    if (stale || locked.current || previous || item.steps.some(kind => !kinds.includes(kind))) return
    // Copy only reusable choices. No saved evidence, private client replies,
    // model routing, prior recommendations or approval carries over.
    reset()
    usedPlaybook.current = true
    setOrigin(item)
    setAcknowledged(false)
    setRole(item.role)
    setProfile(item.profile)
    setGoal(item.goal)
    select(item.steps)
    setMemory([])
    setIssue("")
    setIncoming({ clause: "", incoming: "", confirmed: false })
    setResearchClause("")
    setTopic(undefined)
    setResearchRoute(draftingRoute)
    setResearchDepth(depthFor("drafting", options?.routes))
    setRoute(preset)
    setDepth(depthFor("review", options?.routes))
    setPause(false)
    setAdvice([])
    auto.current = false
    seen.current.clear()
    setBrowsing(false)
  }
  function revise({ previous: completed, add }: RevisionChoice) {
    if (locked.current || stale) return
    reset()
    setPrevious(completed)
    setAdvice(add ? [add] : [])
    select(continuedSteps(completed, kinds, add ? [add.kind] : []))
    if (add?.kind === "research" && add.clause) setResearchClause(add.clause)
    auto.current = false
  }
  async function perform(action: "plan" | "price" | "next" | "all" | "background", stageApproval?: string) {
    if (hidden || locked.current || !live.current || stale || (action === "plan" && !canAdvise)) return
    if (needsReview || (blockedTools && action !== "plan") || (interactiveRules && action === "background")) return
    // A fresh user preview can follow a restored page or a reverted edit.
    // Never resume a stopped sequence or reuse a dismissed approval.
    if ((action === "plan" || action === "price") && !quote && !adviceQuote) halted.current = false
    if (halted.current) return
    locked.current = true
    setBusy(true)
    setFailure(undefined)
    setUpdated(new Date().toISOString())
    try {
      if (action === "plan") {
        const response = await planWithModel(target, adviceRequest, adviceQuote?.approval)
        if (!live.current) return
        setAdviceQuote(undefined)
        if ("pence" in response && response.pence !== undefined) {
          const amount = response.pence
          setPlanningCost(prior => (prior ?? 0) + amount)
        }
        if (halted.current) return
        if (response.status === "preview") setAdviceQuote(response)
        else if (response.status === "planned") {
          if (response.steps.some(item => !available.includes(item.kind))) {
            setFailure({ status: "invalidPlan" })
            return
          }
          setAdvice(response.steps)
          setNoExtra(!!previous && response.steps.length === 0)
          const proposed = response.steps.map(step => step.kind)
          if (previous) {
            const excluded = excludedChecks(goal)
            // Keep pending work unless explicitly excluded. Model advice changes
            // the proposed order only, never the existing signed approval.
            const retained = continuedSteps(previous, kinds, []).filter(kind => !excluded.includes(kind))
            select([...new Set([...proposed, ...retained])])
          } else select(proposed)
        } else setFailure(response)
        return
      }
      if (action === "price") {
        const response = await reviewFromChat(target, request)
        if (!live.current || halted.current) return
        if (response.status === "preview") setQuote(response)
        else setFailure(response.status === "completed" || response.status === "stage" ? { status: "invalid" } : response)
        return
      }
      if (!quote) return
      if (action === "background") {
        if (interactive || guided || stage || finished.length) return
        setQueuing(true)
        const snapshot = quote.quotes.find(step => step.snapshot)?.snapshot
        const result = await submitBackgroundTask(target, { request, approval: quote.approval, snapshot })
        if (!live.current) return
        if (result.status === "queued") setJob(result.id)
        else setFailure(result)
        setQuote(undefined)
        return
      }
      setPaused(undefined)
      if (!stageApproval) auto.current = action === "all"
      for (const offer of progress?.offers ?? []) seen.current.add(offer.kind)
      for (let index = finished.length; index < steps.length; index++) {
        if (!live.current || halted.current) return
        if (Date.now() >= Date.parse(quote.expires)) {
          setFailure({ status: "expired" })
          return
        }
        const snapshot = quote.quotes.find(step => step.snapshot)?.snapshot
        const result = await reviewFromChat(target, request, { index, approval: quote.approval,
          ...(snapshot && { snapshot }), ...(stageApproval && { stageApproval }) })
        stageApproval = undefined
        if (!live.current) return
        setUpdated(new Date().toISOString())
        if (result.status === "stage") {
          setStage(result)
          if (halted.current) close(finished.length > 0)
          return
        }
        if (result.status !== "completed") {
          setFailure(result.status === "preview" ? { status: "invalid" } : result)
          return
        }
        if (result.conversation.id !== conversation) {
          setFailure({ status: "withheld" })
          return
        }
        if (result.negotiation && result.conversation.messages.some(message => message.plan?.id === quote.id)) {
          onNegotiation(quote.id, result.negotiation)
        }
        setStage(undefined)
        update(result.conversation)
        setFinished(prior => [...prior, result.pence])
        const next = checkpoint(result.conversation.messages, revision, kinds, locale)
        const relevant = next?.latest.id === quote.id ? next : undefined
        setProgress(relevant)
        if (halted.current || index === steps.length - 1) {
          close(true)
          return
        }
        if (origin) {
          const reason = pauseAfterStep(origin.pause, result.conversation.messages, quote.id, index, result.negotiation)
          if (reason) {
            auto.current = false
            setPaused(reason)
            return
          }
        }
        if (!auto.current || (pause && relevant?.offers.some(offer => !seen.current.has(offer.kind)))) return
        // Let a pending Stop, revision change or tab switch take effect before dispatch.
        await new Promise(resolve => setTimeout(resolve, 100))
        if (live.current && halted.current) { close(true); return }
      }
    } catch {
      if (live.current) setFailure({ status: running || action === "background" || action === "next" || action === "all" || adviceQuote ? "uncertain" : "unavailable" })
    } finally {
      locked.current = false
      if (live.current) { setQueuing(false); setBusy(false) }
    }
  }
  function stop() {
    halted.current = true
    if (busy) setStopping(true)
    else close(!!job || finished.length > 0)
  }
  const intelligence: IntelligenceAccess | undefined = options?.purposes.includes("review") &&
    options.fields.includes("question") && model && (depth === "auto" || model.reasoning) ? {
      target, actorId, revision, route, depth, saved, onRevision, canRepair: options.purposes.includes("drafting"),
      setRepairing: active => {
        setRepairing(active)
        if (!active && stale) finish(false)
      },
      browse: (number, trigger) => {
        const row = clauses.find(item => item.number === number)
        if (row) browse({ revision, label: row.label, clause: row.id }, trigger)
      },
    } : undefined
  if (assessing && origin && intelligence && allowed && (!stale || repairing)) return <PlaybookIntelligence
    access={intelligence} task={{ action: "assess", item: origin }} close={() => setAssessing(false)} />
  if (browsing && !previous && (!stale || repairing) && !quote && !busy) {
    const current: PlaybookInput = {
      name: origin?.name ?? "", contractType: origin?.contractType ?? "", clientId: origin?.clientId ?? null,
      pause: origin?.pause ?? "none", rules: origin?.rules ?? [], goal, steps, role, profile,
      ...(origin?.criteria && { criteria: origin.criteria }),
    }
    return <AgentPlaybooks monitor={monitor} revision={revision} intelligence={intelligence} initial={initial} target={target} actorId={actorId} current={current} origin={origin} available={kinds}
      close={() => setBrowsing(false)} onApply={applyPlaybook} />
  }
  if (scheduling && quote && !failure && !stale) return <ScheduleFromPlan
    target={target} request={request} quote={quote} actorId={actorId} session={session} back={() => setScheduling(false)} close={stop} />
  return <section className="review-plan" data-review-plan="" aria-label={t("title")}>
    <header>
      <Button size="icon-sm" variant="ghost" type="button" aria-label={t("close")} disabled={busy} onClick={stop}><ArrowLeft /></Button>
      <h3>{t(previous ? "changes" : "title")}</h3>
      <small>{t("rev", { revision: initialRevision.current })}</small>
    </header>
    {job ? <BackgroundReceipt organisation={target.organisationId} id={job} close={stop} /> : <>
    <div className="plan-body" ref={scroll}>
      {!previous && !quote && !adviceQuote && <Button type="button" variant="outline" size="sm"
        data-playbooks-open="" disabled={stale || busy} onClick={() => setBrowsing(true)}>
        <BookOpen data-icon="inline-start" />{pb("open")}
      </Button>}
      {origin && !adviceQuote && <PlaybookConditions item={origin} checks={checks}
        revision={initialRevision.current} acknowledged={acknowledged} setAcknowledged={setAcknowledged}
        locked={!!quote || busy || stale} detach={!previous && !quote ? () => { setOrigin(undefined); setAcknowledged(false) } : undefined} />}
      {origin && !previous && !quote && !adviceQuote && intelligence && allowed &&
        <Button size="sm" type="button" variant="outline" disabled={busy || stale} onClick={() => setAssessing(true)}>
          <Sparkles data-icon="inline-start" />{pb("ai.assess")}
        </Button>}
      {planningCost !== undefined && <p className="plan-info">{t("adviceCost", { cost: cost(planningCost) })}</p>}
      {stage && !failure ? <PlanSimulation stage={stage} busy={busy || stale}
        approve={approval => perform(auto.current ? "all" : "next", approval)} /> : adviceQuote ? <>
        <p>{t(previous ? "historyHelp" : "adviceHelp")}</p>
        <strong>{t("est", { cost: cost(adviceQuote.maxPence) })}</strong>
        <ExactRequest call={adviceQuote} />
      </> : quote ? <div data-plan-quote="">
        {progress && !busy && !stale && !failure && <ReviewFollowUp key={progress.after} previous={progress}
          target={target} conversation={conversation} revise={revise} settings={{ profile, route, depth }} paused />}
        <p className="plan-goal">{goal}</p>
        <div className="plan-total">
          <span>{t(previous ? "newMaximum" : "max")}</span>
          <strong data-plan-total="" data-pence={quote.maxPence}>{cost(quote.maxPence)}</strong>
        </div>
        {previous && <RevisedCost previous={previous} quote={quote} />}
        <p className="plan-info">{attack(role)} · {t("expiry", { time: time(quote.expires) })}</p>
        {quote.runPence !== undefined && <p className="plan-info">{t("runLimit", { cost: cost(quote.runPence) })}</p>}
        {quote.quotes.map(({ kind, call, maxPence, snapshot, calls }, index) => {
          const current = index === finished.length
          const done = index < finished.length
          return <section className="plan-quoted" key={kind} data-current={current && !failure}>
            <div className="plan-line">
              <span className="plan-number">{done ? <Check size={14} /> : index + 1}</span>
              <h4>{t("kind." + kind)}</h4>
              <strong data-plan-price={kind} data-pence={maxPence}>{cost(done ? finished[index] : maxPence)}</strong>
            </div>
            <small>{t(done ? "done" : failure ? current ? "incomplete" : "skipped" : current && running ? "loading" : "pending")} · {t(kind === "research" ? "lawInput" : kind === "simulation" ? "simulationHint" :
              kind === "negotiation" ? "incomingInput" : kind === "memory" ? "memoryInput" : call ? "documentInput" : "localInput")}</small>
            {kind === "attack" && <p>{attack("profiles." + profile + ".name")}</p>}
            {call && <ExactRequest call={call} />}
            {snapshot && <ResearchEvidence snapshot={snapshot} online />}
            {calls?.map(item => <details key={item.role} className="plan-call">
              <summary>{simulation(item.role)} · {t("est", { cost: cost(item.maxPence) })}</summary>
              <ExactRequest call={item} />
            </details>)}
          </section>
        })}
        <p className="plan-info">{t("guidedHint")} {paid && t("costHint")}</p>
      </div> : <>
        {previous && <div className="plan-history" data-plan-prior="">
          <strong>{t("priorChecks", { names: names(previous.completed) })}</strong>
          <p>{t("savedCost")} · {cost(previous.spent)}</p>
          {!!kept.length && <p>{t("carry", { names: names(kept) })}</p>}
          {!!added.length && <p>{t("newChecks", { names: names(added) })}</p>}
          {!!removed.length && <p>{t("removedChecks", { names: names(removed) })}</p>}
          <p className="plan-info">{t("reviseHelp")}</p>
        </div>}
        <label className="plan-goal-label">{t("goal")}
          <textarea data-plan-goal="" rows={3} value={goal} placeholder={t("example")} disabled={busy || stale} maxLength={6000}
            onChange={event => {
              setGoal(event.target.value)
              setFailure(undefined)
              setNoExtra(false)
              if (!previous && (!custom || advice.length)) {
                setSteps(suggest(event.target.value))
                setCustom(false)
              }
              setAdvice([])
            }} />
        </label>
        <div className="plan-actions">
          <Button type="button" variant="outline" size="sm" disabled={busy || !goal.trim() || stale} onClick={() => {
            setSteps(suggest(goal)); setAdvice(previous?.goal === goal ? previous.offers : [])
            setCustom(false); setFailure(undefined); setNoExtra(false)
          }}>{t("useLocal")}</Button>
          {canAdvise && <Button type="button" variant="secondary" size="sm" data-plan-advise=""
            disabled={busy || !goal.trim() || !routeReady || stale || needsReview} onClick={() => perform("plan")}>
            <Sparkles data-icon="inline-start" />{t(previous ? "adaptModel" : "advise")}</Button>}
        </div>
        {previous && allowed && !canAdvise && <p className="plan-info">{t("historyRequired")}</p>}
        {noExtra && <p role="status" className="plan-info">{t("noExtra")}</p>}
        {!allowed && !kinds.includes("research") && <p className="plan-info">{t("localOnly")}</p>}
        {unavailable.length > 0 && <p className="plan-info" role="status">
          {t("disabledTools", { names: unavailable.map(kind => t("kind." + kind)).join(", ") })}
          {unavailable.includes("research") && !lawReady && " " + t("researchScope")}
          {unavailable.includes("research") && researchRestricted && " " + t("soleResearch")}
        </p>}
        <PlanSteps steps={steps} available={available} disabled={busy || stale} select={select} advice={advice} />
        {!steps.length && <p>{t("choose")}</p>}
        {steps.includes("memory") && manageMemory && <div className="plan-special" data-input="memory">
          <PlanMemory manage={manageMemory} value={memory} onChange={setMemory} disabled={busy || stale} />
        </div>}
        {steps.includes("research") && <fieldset className="plan-special" data-input="research" disabled={busy || stale}>
          <legend>{t("kind.research")}</legend>
          <label className="plan-goal-label">{t("clause")}
            <select data-plan-law-clause="" value={researchClause} onChange={event => {
              setResearchClause(event.target.value)
              setTopic(undefined)
            }}>
              <option value="">{t("clause")}</option>
              {clauses.map(item => <option key={item.id} disabled={!item.text.trim()} value={item.id}>{item.label}</option>)}
            </select>
          </label>
          <label className="plan-goal-label">{legal("topic")}
            <select data-plan-topic="" value={subject ?? ""} onChange={event => setTopic(event.target.value as ResearchTopic || undefined)}>
              <option value="">{legal("choose")}</option>
              {Object.keys(researchTopics).map(id => <option key={id} value={id}>{legal(id)}</option>)}
            </select>
          </label>
          <label className="plan-goal-label">{t("draftingModel")}
            <select value={researcher ? researchRoute : ""} onChange={event => {
              const next = draftingModels.find(item => item.id === event.target.value)
              if (next) { setResearchRoute(next.id); if (!next.reasoning) setResearchDepth("auto") }
            }}>
              {!researcher && <option disabled value="">{t("unavailable")}</option>}
              {draftingModels.map(item => <option key={item.id} value={item.id}>{item.provider} · {item.model}</option>)}
            </select>
          </label>
          {researcher?.reasoning && <label className="plan-goal-label">{t("depth")}
            <select value={researchDepth} onChange={event => setResearchDepth(event.target.value as ReasoningDepth)}>
              {reasoningDepths.map(id => <option key={id} value={id}>{modelText(id)}</option>)}
            </select>
          </label>}
          <ResearchDisclosure topic={subject} assessment={confirmed.reviewDates?.assessment} />
        </fieldset>}
        {steps.includes("negotiation") && <div className="plan-special" data-input="negotiation">
          <PlanNegotiation clauses={clauses} value={incoming} onChange={setIncoming} revision={revision} disabled={busy || stale} />
        </div>}
        {steps.includes("simulation") && <div className="plan-special" data-input="simulation">
          <label className="plan-goal-label">{t("dispute")}
            <textarea rows={3} data-plan-issue="" value={dispute} maxLength={1500} disabled={busy || stale}
              onChange={event => setIssue(event.target.value)} />
          </label>
          <p className="plan-info">{t("simulationHint")}</p>
        </div>}
        <fieldset className="plan-settings" disabled={busy || stale}>
          <legend>{t("settings")}</legend>
          <label>{t("role")}
            <select value={role} disabled={!!previous} onChange={event => setRole(event.target.value === "client" ? "client" : "supplier")}>
              <option value="supplier">{attack("supplier")}</option><option value="client">{attack("client")}</option>
            </select>
          </label>
          {steps.includes("attack") && <label>{t("profile")}
            <select value={profile} onChange={event => setProfile(event.target.value as AttackProfile)}>
              {attackProfiles.map(id => <option key={id} value={id}>{attack("profiles." + id + ".name")}</option>)}
            </select>
          </label>}
          {allowed && <>
            <label className="plan-model">{t("model")}
              <select value={model ? route : ""} onChange={event => {
                const next = models.find(item => item.id === event.target.value)
                if (next) { setRoute(next.id); if (!next.reasoning) setDepth("auto") }
              }}>
                {!model && <option disabled value="">{t("unavailable")}</option>}
                {models.map(item => <option key={item.id} value={item.id}>{item.provider} · {item.model}</option>)}
              </select>
            </label>
            {model?.reasoning && <label>{t("depth")}
              <select value={depth} onChange={event => setDepth(event.target.value as ReasoningDepth)}>
                {reasoningDepths.map(id => <option key={id} value={id}>{modelText(id)}</option>)}
              </select>
            </label>}
          </>}
        </fieldset>
      </>}
    </div>
    <footer>
      {!quote && !adviceQuote && needsReview && <button type="button" className="plan-missing"
        onClick={() => scroll.current?.querySelector<HTMLInputElement>("[data-playbook-ack]")?.focus()}>
        {pb("pending")}
      </button>}
      {!quote && !adviceQuote && blockedTools && <p role="alert">{pb("blocked")}</p>}
      {paused && quote && !failure && <PlaybookPauseNotice reason={paused} step={steps[finished.length - 1]} next={steps[finished.length]} />}
      {!quote && !adviceQuote && needsInput.length > 0 && <button className="plan-missing" type="button"
        onClick={() => scroll.current?.querySelector('[data-input="' + needsInput[0] + '"]')?.scrollIntoView({ block: "start" })}>
        {t("finishSetup", { names: needsInput.map(kind => t("kind." + kind)).join(", ") })}
      </button>}
      {failure && <p role="alert">{t(problem ?? "failed")} {quote && failure.pence !== undefined && t("charge", { cost: cost(failure.pence) })}</p>}
      {quote && <div className="plan-progress" role="status" aria-live="polite">
        <span>{t("spent")} <strong>{cost(settled)}</strong></span>
        {running && <span>{t("inFlight")} <strong>{cost(flight)}</strong></span>}
        {!failure && <span>{t("forecast")} <strong>{cost(remaining)}</strong></span>}
        <small>{t("updated", { time: time(updated) })}</small>
      </div>}
      {failure && quote ? <div className="plan-actions">
        <Button size="sm" variant="outline" type="button" onClick={stop}>{t(finished.length ? "previous" : "close")}</Button>
        {!stale && !busy && <Button size="sm" type="button" onClick={() => {
          if (progress) revise({ previous: progress })
          else { select(steps.slice(finished.length)); reset() }
        }}>{t("newPlan")}</Button>}
      </div> : quote ? <>
        {!busy && !stage && steps.length - finished.length > 1 && <label className="plan-pause">
          <input type="checkbox" data-plan-pause="" checked={pause} onChange={event => setPause(event.target.checked)} />
          {t("pause")}
        </label>}
        {queuing && <p role="status">{t("backgroundSaving")}</p>}
        {!busy && !stage && !finished.length && <p className="plan-info">
          {interactiveRules ? pb("protected") : t(interactive ? "backgroundInteractive" : guided ? "backgroundPause" : "backgroundInfo")}</p>}
        {running && <p role="status" className="plan-info">{stopping ? t("stopping") :
          t("step", { index: Math.min(finished.length + 1, steps.length), count: steps.length }) + " · " + t("stopHelp")}</p>}
        <div className="plan-actions">
          {!busy && !stage && <Button variant="outline" size="sm" type="button" data-plan-next="" onClick={() => perform("next")}>
            <ChevronRight data-icon="inline-start" />{t("next")}</Button>}
          {!busy && !stage && steps.length - finished.length > 1 && <Button size="sm" type="button" data-plan-run=""
            onClick={() => perform("all")}>{t(finished.length ? "remaining" : "run")}</Button>}
          {!busy && !stage && !finished.length && !interactive && !interactiveRules &&
            <BackgroundStart disabled={stale || guided} start={() => perform("background")} />}
          {!busy && !stage && !finished.length && !interactiveRules && scheduleEligible(request) &&
            <Button type="button" size="sm" variant="outline" data-schedule-open="" disabled={stale}
              onClick={() => setScheduling(true)}><CalendarClock data-icon="inline-start" />{t("schedule")}</Button>}
          {queuing ? null : finished.length || stage || busy ? <Button size="sm" variant="outline" type="button" data-plan-stop="" disabled={stopping} onClick={stop}>
            <Square data-icon="inline-start" />{t("stop")}</Button>
            : <Button variant="ghost" type="button" size="sm" onClick={reset}>{t("edit")}</Button>}
        </div>
      </> : adviceQuote ? <div className="plan-actions">
        <Button size="sm" type="button" variant="outline" disabled={busy} onClick={reset}>{t("edit")}</Button>
        <Button size="sm" type="button" disabled={busy || stale} data-plan-approve-advice="" onClick={() => perform("plan")}>{t("approveAdvice")}</Button>
      </div> : <Button size="sm" type="button" data-plan-preview="" disabled={busy || stale || !goal.trim() || !steps.length || blockedTools || needsReview || !!needsInput.length || (review && !routeReady)}
        onClick={() => perform("price")}>{busy && <LoaderCircle data-icon="inline-start" className="animate-spin" />}{t(busy ? "pricing" : steps.includes("research") ? "lookupPrice" : "price")}</Button>}
    </footer>
    </>}
  </section>
}
