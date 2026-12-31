// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useRef, useState } from "react"
import { ArrowLeft, ArrowRight, FileSearch, ListChecks, RefreshCw } from "lucide-react"
import { useFormatter, useLocale, useTranslations } from "next-intl"
import { submitBackgroundTask } from "@/app/workspace/background-task"
import { BackgroundReceipt, BackgroundStart } from "./background-task"
import { executeAgentTask } from "@/app/workspace/agent-task"
import { needsTaskContext, type TaskFailure, type TaskPreview, type TaskRequest, type TaskResponse } from "@/lib/agent-task"
import type { PlanTarget } from "@/lib/chat-review-plan"
import type { ReviewFinding } from "@/lib/contract-review"
import type { ChatMessage } from "@/lib/document-conversation"
import { depthFor, modelFor, reasoningDepths, type ModelChatOptions, type ReasoningDepth } from "@/lib/model-chat"
import { Button } from "@/components/ui/button"
import { EditComparison } from "./agent-edit-cards"
import { ExactRequest } from "./chat-review-plan"
import { ProposalImpact } from "./proposal-impact"

export type TaskEntry = { conversation: string; revision: number } & TaskStart
export type TaskStart = (
  | { action: "repair"; initial: string; clarification?: string }
  | { action: "apply" | "recheck"; turn: string; finding: ReviewFinding }
)

export type TaskCompletion = Extract<TaskResponse, { status: "saved" | "answered" }>
const stages = ["repair", "apply", "recheck"] as const
export const taskErrors = {
  denied: "denied", stale: "changed", expired: "expired", invalidReview: "invalidReview", reviewScope: "reviewScope",
  invalid: "failed", unavailable: "unavailable", uncertain: "uncertain", duplicate: "duplicate", budget: "budget",
  retention: "retention", size: "size", withheld: "unavailable", invalidEdits: "failed",
  invalidResearch: "failed", researchScope: "failed", researchUnavailable: "failed",
} as const satisfies Record<TaskFailure, string>

export function TaskProgress({ stage }: { stage: TaskEntry["action"] }) {
  const t = useTranslations("agentTask")
  return <ol aria-label={t("progress")} className="task-progress">
    {stages.map((id, i) => <li key={id} aria-current={stage === id ? "step" : undefined}>
      {i > 0 && <ArrowRight aria-hidden="true" size={13} />}{t("stage." + id)}
    </li>)}
  </ol>
}

// A shared clause is a navigation hint. It cannot prove that the model found
// the same problem, or that an omitted finding was resolved.
export function TaskOutcome({ message, messages, revision }: {
  message: ChatMessage; messages: ChatMessage[]; revision: number
}) {
  const t = useTranslations("agentTask")
  const format = useFormatter()
  const review = message.review
  const task = review?.task
  if (task?.kind !== "recheck" || !message.usage || !review) return null
  const source = messages.find(item => item.turnId === task.turn && item.usage?.revision === task.revision)
  const original = source?.review?.findings.find(item => item.id === task.finding)
  if (!original || original.edits[0]?.appliedRevision !== message.usage.revision) return null
  const clauses = new Set(original.evidence.map(item => item.clause))
  const linked = review.findings.filter(issue => issue.evidence.some(item => clauses.has(item.clause))).length
  return <div className="plan-history" data-task-outcome="">
    <TaskProgress stage="recheck" />
    <strong>{t("rechecked", { revision: message.usage.revision })}</strong>
    <p dir="auto">{original.title}</p>
    <p>{t("applied", { count: original.edits.length, from: message.usage.revision - 1, to: message.usage.revision })}</p>
    <p>{review.findings.length ? t("remaining", { linked, other: review.findings.length - linked }) : t("none")}</p>
    <p className="plan-info">{t("checkCost", { cost: format.number(message.usage.pence / 100, { currency: "GBP", style: "currency" }) })}</p>
    {message.usage.revision !== revision && <strong>{t("historical")}</strong>}
  </div>
}

export function TaskFollowUp({ message, messages, finding, revision, disabled, open }: {
  message: ChatMessage; messages: ChatMessage[]; finding: ReviewFinding; revision: number; disabled: boolean
  open: (entry: TaskStart) => void
}) {
  const t = useTranslations("agentTask")
  const turn = message.turnId
  if (!turn || !message.review || message.review.attack) return null
  const first = finding.edits[0]
  if (first?.status === "accepted") {
    const result = messages.find(item => {
      const task = item.review?.task
      return task?.kind === "recheck" && task.turn === turn && task.finding === finding.id
    })
    if (result?.usage) return <p className="plan-info">{t("rechecked", { revision: result.usage.revision })}</p>
    if (first.appliedRevision !== revision) return null
    return <Button type="button" size="sm" variant="outline" data-task-retry="" disabled={disabled}
      onClick={() => open({ action: "recheck", turn, finding })}>
      <RefreshCw data-icon="inline-start" />{t("retry")}
    </Button>
  }
  if (first?.status === "rejected") return null
  if (!first) {
    if (message.usage?.revision !== revision) return null
    if (!finding.question && finding.kind !== "contradiction") return null
    return <Button type="button" size="sm" variant="outline" data-task-clarify="" disabled={disabled}
      onClick={() => open({ action: "repair", initial: "", clarification: finding.question || finding.title })}>
      {t("clarify")}<ArrowRight data-icon="inline-end" />
    </Button>
  }
  return <Button type="button" size="sm" variant="outline" className="h-auto min-h-8 whitespace-normal text-primary"
    data-task-inspect="" disabled={disabled} onClick={() => open({ action: "apply", turn, finding })}>
    <ListChecks data-icon="inline-start" />{t("inspect")}
  </Button>
}

export function AgentTaskPane({ entry, options, target, current, saved, close, complete }: {
  entry: TaskEntry
  options: ModelChatOptions
  target: PlanTarget
  current: number
  saved: boolean
  close: () => void
  complete: (result: TaskCompletion, goal: string) => void
}) {
  const t = useTranslations("agentTask")
  const plan = useTranslations("reviewPlan")
  const model = useTranslations("modelChat")
  const review = useTranslations("agreementReview")
  const locale = useLocale() === "ru" ? "ru" : "en-GB"
  const format = useFormatter()
  const cost = (pence: number) => format.number(pence / 100, { style: "currency", currency: "GBP" })
  const { action, conversation, revision } = entry
  const preset = modelFor("review", options.routes)
  const models = options.models.filter(choice => choice.id === preset || options.routes?.choices?.includes(choice.id))
  const [route, setRoute] = useState(models.find(item => item.id === preset)?.id ?? models[0]?.id)
  const [depth, setDepth] = useState<ReasoningDepth>(depthFor("review", options.routes))
  const [goal, setGoal] = useState(entry.action === "repair" ? entry.initial : "")
  const [preview, setPreview] = useState<TaskPreview>()
  const [job, setJob] = useState<string>()
  const [queuing, setQueuing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<{ status: TaskFailure; pence?: number }>()
  const locked = useRef(false)
  const body = useRef<HTMLDivElement>(null)
  const stale = !saved || current !== revision
  const selected = models.find(item => item.id === route)
  const request: TaskRequest = entry.action === "repair" ?
    { conversation, revision, locale, action: entry.action, goal: goal.trim(), route, depth: selected?.reasoning ? depth : "auto" } :
    { conversation, revision, locale, action: entry.action, turn: entry.turn, finding: entry.finding.id }
  const repair = action === "repair"
  const missingContext = repair && needsTaskContext(goal)
  const applying = action === "apply"
  useEffect(() => {
    if (stale) setPreview(undefined)
  }, [stale])
  useEffect(() => {
    if (body.current) body.current.scrollTop = 0
  }, [preview])
  async function run(background = false) {
    if (locked.current || stale || missingContext) return
    locked.current = true
    setBusy(true)
    setFailure(undefined)
    try {
      if (background && preview && !applying) {
        setQueuing(true)
        const result = await submitBackgroundTask(target, { request, approval: preview.approval })
        if (result.status === "queued") setJob(result.id)
        else setFailure(result)
        setPreview(undefined)
        return
      }
      const result = await executeAgentTask(target, request, preview?.approval)
      if (result.status === "preview") setPreview(result)
      else if (result.status === "answered" || result.status === "saved") complete(result, goal)
      else {
        setPreview(undefined)
        setFailure(result)
      }
    } catch {
      setPreview(undefined)
      setFailure({ status: preview ? "uncertain" : "unavailable" })
    } finally {
      setQueuing(false)
      locked.current = false
      setBusy(false)
    }
  }
  return <section className="review-plan" data-agent-task={action} aria-label={t("title")}>
    <header>
      <Button size="icon-sm" variant="ghost" type="button" aria-label={t("back")} disabled={busy} onClick={close}><ArrowLeft /></Button>
      <h3>{t(repair ? "title" : applying ? "confirm" : "retry")}</h3>
      <small>{plan("rev", { revision })}</small>
    </header>
    {job ? <BackgroundReceipt organisation={target.organisationId} id={job} close={close} /> : <>
    <div ref={body} className="plan-body">
      <TaskProgress stage={action} />
      {entry.action === "repair" ? <>
        {entry.clarification && <div className="plan-history">
          <strong>{t("decision")}</strong><p dir="auto">{entry.clarification}</p>
          <p className="plan-info">{t("localQuestion")}</p>
        </div>}
        {preview ? <p dir="auto" className="plan-goal">{goal}</p> : <>
          <label className="plan-goal-label">{t("goal")}
            <textarea autoFocus rows={4} maxLength={6000} value={goal} disabled={busy} data-task-goal=""
              onChange={event => { setGoal(event.target.value); setFailure(undefined) }} placeholder={t("example")} />
          </label>
          {missingContext && <p role="status">{t("obligation")}</p>}
          <fieldset className="plan-settings" disabled={busy}>
            <label>{plan("model")}
              <select value={route} onChange={event => { setRoute(event.target.value); setDepth("auto") }}>
                {models.map(item => <option key={item.id} value={item.id}>{item.provider} · {item.model}</option>)}
              </select>
            </label>
            {selected?.reasoning && <label>{plan("depth")}
              <select value={depth} onChange={event => setDepth(event.target.value as ReasoningDepth)}>
                {reasoningDepths.map(id => <option key={id} value={id}>{model(id)}</option>)}
              </select>
            </label>}
          </fieldset>
        </>}
        <p>{t("scope")}</p>
        <p className="plan-info">{t("later")}</p>
      </> : <>
        <strong dir="auto">{entry.finding.title}</strong>
        <p dir="auto">{entry.finding.risk}</p>
        {applying && <>
          {entry.finding.edits.map(edit => <div key={edit.id} className="agent-edit-card grid min-w-0 grid-cols-1" data-task-edit="">
            <strong dir="auto">{edit.label}</strong>
            <EditComparison edit={edit} />
          </div>)}
          <ProposalImpact edits={entry.finding.edits} revision={revision} />
          <p>{review("sharing")}</p>
        </>}
        <p className="plan-info">{t(applying ? "applyScope" : "retryScope")}</p>
      </>}
      {preview && <div className="plan-history">
        <strong>{t("transmit", { revision: preview.revision })}</strong>
        <ExactRequest call={preview} />
      </div>}
    </div>
    <footer>
      {stale && !busy && <p role="alert">{plan("changed")}</p>}
      {failure && <p role="alert">{plan(taskErrors[failure.status])} {failure.pence !== undefined &&
        plan("charge", { cost: cost(failure.pence) })} {applying && t("checkSave")}</p>}
      {busy && <p role="status">{queuing ? plan("backgroundSaving") : t(!preview ? "pricing" : repair ? "checking" : applying ? "saving" : "rechecking")}</p>}
      {preview && <div data-task-cost="" className="grid gap-1">
        {!repair && <div className="plan-line"><span>{t("prior")}</span><strong>{cost(preview.priorPence)}</strong></div>}
        <div className="plan-total"><span>{t(repair ? "maximum" : "extra")}</span><strong>{cost(preview.maxPence)}</strong></div>
        <p className="plan-info">{t("expires", { time: format.dateTime(new Date(preview.expires), { timeStyle: "medium" }) })}</p>
      </div>}
      {preview && !applying && <p className="plan-info">{plan("backgroundInfo")}</p>}
      <div className="plan-actions">
        {preview ? <>
          <Button variant="outline" size="sm" type="button" disabled={busy} onClick={() => repair ? setPreview(undefined) : close()}>
            {t(repair ? "adjust" : "back")}
          </Button>
          {!applying && <BackgroundStart disabled={busy || stale} start={() => run(true)} />}
          <Button size="sm" type="button" className="h-auto min-h-8 whitespace-normal" data-task-confirm="" disabled={busy || stale} onClick={() => run()}>
            {t(repair ? "start" : applying ? "apply" : "recheck")}
          </Button>
        </> : <Button size="sm" type="button" data-task-price="" disabled={busy || stale || (repair && (!goal.trim() || !selected || missingContext))} onClick={() => run()}>
          <FileSearch data-icon="inline-start" />{t(repair ? "price" : "recheckPrice")}
        </Button>}
      </div>
    </footer>
    </>}
  </section>
}
