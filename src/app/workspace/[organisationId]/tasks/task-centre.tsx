// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useState } from "react"
import { useFormatter, useTranslations } from "next-intl"
import {
  ArrowUpRight, CalendarClock, CheckCircle2, ChevronRight, CircleDashed, CircleHelp, Clock3, FileText,
  CircleStop, History, ListChecks, LockKeyhole, Pause, Play, ReceiptText, RefreshCw, Search, Timer,
} from "lucide-react"
import { controlBackgroundTask } from "@/app/workspace/background-task"
import { Button, buttonVariants } from "@/components/ui/button"
import type { BackgroundCommand } from "@/lib/background-task"
import { listSchedules } from "@/app/workspace/agent-schedule"
import type { ScheduleSummary } from "@/lib/agent-schedule"
import { ScheduleList } from "./schedules"
import { activeJob, taskStates, type CentreTask, type CentreSnapshot } from "@/lib/task-centre"
import "./task-centre.css"

const symbols = {
  queued: Timer, running: Play, pausing: Clock3, paused: Pause, cancelling: Clock3, cancelled: CircleStop,
  decision: CircleHelp, reserved: Clock3, unfinished: CircleDashed,
  completed: CheckCircle2, historical: History, stopped: CircleStop, receipt: ReceiptText,
}

function useLabels() {
  const t = useTranslations("taskCentre")
  const plan = useTranslations("reviewPlan")
  const fmt = useFormatter()
  return {
    t,
    name: (id: CentreTask["kind"]) => ["plan", "repair", "recheck", "modelReview", "chat", "drafting", "translation"].includes(id)
      ? t("kinds." + id) : plan("kind." + id),
    cost: (pence: number) => fmt.number(pence / 100, { style: "currency", currency: "GBP" }),
    when: (time: string) => fmt.dateTime(new Date(time), { dateStyle: "medium", timeStyle: "short" }),
  }
}

function address(org: string, task: CentreTask, turn = task.target) {
  const url = `/workspace/${org}/projects/${task.projectId}/contracts/${task.contractId}`
  if (task.conversation && task.simulation) {
    return url + "#chat?" + new URLSearchParams({ session: task.conversation, simulation: task.simulation })
  }
  return task.conversation && turn ? url + "#chat?" + new URLSearchParams({ session: task.conversation, turn }) : url
}

function TaskStatus({ task }: { task: CentreTask }) {
  const { t } = useLabels()
  const Icon = symbols[task.status]
  return <span className="tc-state" data-status={task.status}>
    <Icon size={15} aria-hidden="true" />{t("states." + task.status)}
  </span>
}

function TaskLink({ task, org, compact }: { task: CentreTask; org: string; compact?: boolean }) {
  const { t } = useLabels()
  const label = task.simulation ? t("case") : !task.target ? t("document") : task.status === "decision" ? t("decision") :
    task.status === "unfinished" ? t("resume") : t("open")
  return <a href={address(org, task)} target="_blank" rel="noopener noreferrer"
    data-centre-open={compact ? "" : undefined} title={label} aria-label={label + " · " + task.contract}
    className={buttonVariants(compact ? { size: "icon", variant: "ghost" } : { size: "default" })}>
    {!compact && label}<ArrowUpRight aria-hidden="true" data-icon="inline-end" />
  </a>
}

function Progress({ task }: { task: CentreTask }) {
  const t = useTranslations("taskCentre")
  if (task.arguments) return <span>{t("arguments", task.arguments)}</span>
  if (task.kind !== "plan") return null
  const done = task.steps.filter(s => s.turn && s.kind !== "recheck").length
  return <span>{t("progress", { done, total: done + task.remaining.length })}</span>
}

type BackgroundJob = NonNullable<CentreTask["jobs"]>[number]
type Controls = { actorId: string; org: string; reload: () => void }

function BackgroundRun({ job, org, actorId, reload }: Controls & { job: BackgroundJob }) {
  const { t, cost, name } = useLabels()
  const format = useFormatter()
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  const { id, state, reason, done, total } = job
  const pause = state === "running" || state === "queued"
  const active = activeJob(job)
  async function act(action: BackgroundCommand) {
    if (pending) return
    setPending(true)
    setFailed(false)
    const saved = await controlBackgroundTask(org, actorId, id, action).catch(() => false)
    setFailed(!saved)
    setPending(false)
    reload()
  }
  return <section className="tc-job" data-job-id={id} data-job-state={state} aria-busy={pending}>
    <div className="tc-line">
      <h3>{t("background")}</h3>
      <strong role="status">{t("states." + state)}</strong>
    </div>
    <small>{name(job.kind)} · {t("revision", { n: job.revision })} · {t("progress", { done, total })}</small>
    {active && <progress value={done} max={total} aria-label={t("progress", { done, total })} />}
    <small>{t("ceiling", { price: cost(job.maxPence) })}{active && <> · {t("expires", {
      time: format.dateTime(new Date(job.expiresAt), { timeStyle: "medium" }),
    })}</>}</small>
    {reason && <p>{t("reasons." + reason)} {t("newQuote")}</p>}
    {(state === "running" || state === "pausing" || state === "cancelling") && <p>{t("settle")}</p>}
    {active && state !== "cancelling" && <div className="tc-actions">
      {pause && <Button type="button" variant="outline" disabled={pending} data-background-action="pause"
        onClick={() => act("pause")}><Pause data-icon="inline-start" />{t("pause")}</Button>}
      {state === "paused" && <Button type="button" disabled={pending} data-background-action="resume"
        onClick={() => act("resume")}><Play data-icon="inline-start" />{t("continue")}</Button>}
      <Button type="button" variant="destructive" disabled={pending} data-background-action="cancel"
        onClick={() => act("cancel")}><CircleStop data-icon="inline-start" />{t("cancel")}</Button>
    </div>}
    {failed && <p role="alert">{t("controlFailed")}</p>}
  </section>
}

function TaskDetails({ task, ...controls }: Controls & { task: CentreTask }) {
  const { org } = controls
  const { t, cost, name, when } = useLabels()
  const metered = task.steps.some(step => step.calls)
  return <article className="tc-detail" id="task-detail" aria-label={t("details")} tabIndex={-1}>
    <header>
      <TaskStatus task={task} />
      <h2>{task.title || name(task.kind)}</h2>
      <p>{task.project} · {task.contract}</p>
      <p>{task.session && <>{t("session", { name: task.session })} · </>}{t("latest", { n: task.head })}</p>
      {task.status === "historical" && <p>{t("historical")}</p>}
      {task.status === "receipt" && <p>{t("unlinked")}</p>}
      {!!task.openCalls && <p>{t("waiting")}</p>}
      <TaskLink task={task} org={org} />
    </header>
    {task.jobs?.toReversed().map(job => <BackgroundRun key={job.id} job={job} {...controls} />)}
    {!!(task.steps.length || task.remaining.length) && <section>
      <div className="tc-line">
        <h3>{t("timeline")}</h3>
        <Progress task={task} />
      </div>
      <ol className="tc-timeline">
        {task.steps.map((step, i) => <li key={step.turn ?? i}>
          {step.turn || (task.simulation && step.summary) ? <CheckCircle2 aria-hidden="true" /> : <ReceiptText aria-hidden="true" />}
          <div className="tc-line">
            <strong>{name(step.kind)}</strong>
            {!!step.calls && <span>{step.openCalls ? t("reserved", { price: cost(step.held) }) : cost(step.pence)}</span>}
          </div>
          <small>{when(step.time)}{step.revision && <> · {t("revision", { n: step.revision })}</>}
            {step.applied && <> → {step.applied}</>}</small>
          {step.model && <small>{step.model}{step.calls > 1 && <> · {t("calls", { count: step.calls })}</>}</small>}
          {step.summary && <p dir="auto">{step.summary}</p>}
          {step.clarification && <p dir="auto"><strong>{step.clarification}</strong></p>}
          {step.preview?.length ? <details className="tc-edits">
            <summary>{t("preview", { count: step.preview.length })}</summary>
            {step.preview.map((edit, index) => <div key={index}>
              <strong dir="auto">{edit.clause}</strong>
              <del dir="auto" aria-label={t("before")}>{edit.before}</del>
              <ins dir="auto" aria-label={t("after")}>{edit.after}</ins>
            </div>)}
          </details> : null}
          {!step.turn && !task.simulation && (task.target || task.jobs) && !step.openCalls &&
            !task.jobs?.some(activeJob) && <p>{t(step.kind === "recheck" ? "missing" : "unlinked")}</p>}
          <div className="tc-facts">
            {step.needsInput && <strong>{t("input")}</strong>}
            {(["pending", "accepted", "rejected", "findings", "outdated"] as const).map(key => step[key] ?
              <span key={key}>{t(key === "outdated" ? "changed" : key, { count: step[key] })}</span> : null)}
          </div>
          {step.turn && task.steps.length > 1 && <a target="_blank" rel="noopener noreferrer" href={address(org, task, step.turn)}>
            {t("record")}<ArrowUpRight size={14} aria-hidden="true" /></a>}
        </li>)}
      </ol>
      {!!task.remaining.length && <div className="tc-remaining">
        <strong>{t("remaining")}</strong><p>{task.remaining.map(name).join(" · ")}</p>
        {task.forecast !== undefined && <p>{t("forecast", { price: cost(task.forecast) })}</p>}
      </div>}
    </section>}
    <footer>
      <div className="tc-line"><strong>{t("costs")}</strong>
        <strong>{metered ? cost(task.pence) : t("noReceipt")}</strong></div>
      {!!task.openCalls && <p>{t("reserved", { price: cost(task.held) })}</p>}
    </footer>
  </article>
}

function TaskList({ snapshot, jobId, ...controls }: Controls & { snapshot: CentreSnapshot; jobId?: string }) {
  const { org } = controls
  const { t, name, cost, when } = useLabels()
  const [filter, setFilter] = useState({ state: "", project: "", contract: "", search: "" })
  // Select by queue ID across the transition from waiting to saved chat
  // history, even when a continuation joins an older task.
  const [choice, setChoice] = useState<string | undefined>(jobId)
  const [limit, setLimit] = useState(15)
  const receipts = snapshot.tasks.filter(item => item.status === "receipt")
  const tasks = snapshot.tasks.filter(item => item.status !== "receipt")
  const { state, project, contract, search } = filter
  const ledger = state === "receipt" || !tasks.length
  const projects = new Map(snapshot.tasks.map(item => [item.projectId, item.project]))
  const scoped = snapshot.tasks.filter(item => !project || item.projectId === project)
  const agreements = new Map(scoped.map(item => [item.projectId + "/" + item.contractId, item.contract]))
  const needle = search.trim().toLocaleLowerCase()
  const hits = scoped.filter(item => (ledger ? item.status === "receipt" : item.status !== "receipt" &&
    (!state || item.status === state || item.jobs?.some(job => activeJob(job) && job.state === state))) &&
    (!contract || item.projectId + "/" + item.contractId === contract) &&
    (!needle || [item.project, item.contract, item.title, item.session, name(item.kind), ...item.remaining.map(name),
      ...item.steps.flatMap(step => [step.summary, step.model, name(step.kind)])]
      .some(text => text?.toLocaleLowerCase().includes(needle))))
  const chosen = choice && hits.find(item => item.id === choice || item.jobs?.some(job => job.id === choice))
  const visible = hits.slice(0, limit)
  if (chosen && !visible.includes(chosen)) visible.unshift(chosen)
  const selected = chosen || visible[0]
  function change(part: Partial<typeof filter>) {
    setFilter({ ...filter, ...part })
    setLimit(15)
    setChoice(undefined)
  }
  function choose(task: CentreTask) {
    setChoice(task.jobs?.at(-1)?.id ?? task.id)
    if ((document.getElementById("task-detail")?.parentElement?.clientWidth ?? 0) <= 840) {
      document.getElementById("task-detail")?.focus()
    }
  }
  return <>
    <div className="tc-summary">
      <button type="button" disabled={!tasks.length} aria-pressed={!ledger && state === "decision"}
        onClick={() => change({ state: "decision", project: "", contract: "", search: "" })}>
        <span>{t("states.decision")}</span><strong>{tasks.filter(task => task.status === "decision").length}</strong>
      </button>
      <button type="button" disabled={!tasks.length} onClick={() => change({ state: "", project: "", contract: "", search: "" })}>
        <span>{t("all")}</span><strong>{tasks.length}</strong>
      </button>
      <div title={t("chargeHelp")}><span>{t("cost")}</span><strong data-centre-charged="">{cost(snapshot.pence)}</strong></div>
      <div title={t("chargeHelp")}><span>{t("held")}</span><strong>{cost(snapshot.held)}</strong></div>
    </div>
    {choice && choice === jobId && !chosen ? <div className="tc-blank">
      <p role="status">{t("unavailableJob")}</p>
      <Button type="button" variant="link" onClick={() => setChoice(undefined)}>{t("all")}</Button>
    </div> : !snapshot.tasks.length ? <div className="tc-blank"><ListChecks aria-hidden="true" />
      <h2>{t("empty")}</h2><p>{t("getStarted")}</p></div> : <>
      <div className="tc-filters">
        <label><Search aria-hidden="true" size={17} />
          <input type="search" data-centre-search="" placeholder={t("search")} aria-label={t("search")}
            value={search} onChange={event => change({ search: event.target.value })} />
        </label>
        <select aria-label={t("state")} value={ledger ? "receipt" : state} disabled={!tasks.length} onChange={event => change({ state: event.target.value })}>
          <option value="">{t("state")}</option>
          {taskStates.map(value => <option value={value} key={value}>{t("states." + value)}</option>)}
        </select>
        <select aria-label={t("project")} value={project} onChange={event => change({ project: event.target.value, contract: "" })}>
          <option value="">{t("project")}</option>
          {[...projects].map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
        <select aria-label={t("contract")} value={contract} onChange={event => change({ contract: event.target.value })}>
          <option value="">{t("contract")}</option>
          {[...agreements].map(([id, label]) => <option key={id} value={id}>{label}</option>)}
        </select>
      </div>
      <div className="tc-line tc-results">
        <div className="tc-line">
          <span role="status">{t(ledger ? "charges" : "results", { count: hits.length })}</span>
          {!!receipts.length && !!tasks.length && <Button type="button" size="sm" variant="ghost"
            onClick={() => change({ state: ledger ? "" : "receipt", project: "", contract: "", search: "" })}>
            <ReceiptText data-icon="inline-start" />{ledger ? t("all") : t("charges", { count: receipts.length })}
          </Button>}
        </div>
        {(project || contract || state || search) && <Button type="button" size="sm" variant="ghost"
          onClick={() => change({ project: "", state: "", contract: "", search: "" })}>{t("reset")}</Button>}
      </div>
      {!selected ? <div className="tc-blank">{t("noMatch")}</div> : <div className="tc-grid">
        <div className="tc-queue">
          <ol aria-label={t("list")}>
            {visible.map(task => <li key={task.id} data-centre-row={task.status} data-selected={selected === task || undefined}>
              <button type="button" data-centre-details="" aria-controls="task-detail" aria-pressed={selected === task}
                onClick={() => choose(task)}>
                <span className="tc-line"><TaskStatus task={task} /><time dateTime={task.time}>{when(task.time)}</time></span>
                <strong className="tc-title" dir="auto">{task.title || name(task.kind)}</strong>
                <span className="tc-source"><FileText size={14} aria-hidden="true" />
                  <span className="truncate">{task.project} · {task.contract}</span>
                </span>
                <span className="tc-line">
                  <span className="tc-tags">{task.title ? name(task.kind) : task.jobs ? t("background") : task.steps[0]?.model}
                    {task.status === "decision" && task.jobs?.filter(activeJob).map(job =>
                      <strong key={job.id}>{t("states." + job.state)}</strong>)}
                    {!!task.pending && <strong>{t("pending", { count: task.pending })}</strong>}
                    <Progress task={task} />
                  </span>
                  {task.openCalls ? t("reserved", { price: cost(task.held) }) : task.steps.some(s => s.calls) && cost(task.pence)}
                </span>
              </button>
              <TaskLink task={task} compact org={org} />
            </li>)}
          </ol>
          {visible.length < hits.length && <Button type="button" variant="outline" onClick={() => setLimit(limit + 15)}>
            {t("more")}<ChevronRight data-icon="inline-end" />
          </Button>}
        </div>
        <TaskDetails task={selected} {...controls} />
      </div>}
    </>}
  </>
}

export function TaskCentre({ organisationId, actorId, jobId, scheduleId }: {
  organisationId: string; actorId: string; jobId?: string; scheduleId?: string
}) {
  const { t } = useLabels()
  const format = useFormatter()
  const [snapshot, setSnapshot] = useState<CentreSnapshot>()
  const [schedules, setSchedules] = useState(!!scheduleId)
  const [rules, setRules] = useState<ScheduleSummary[]>()
  const [issue, setIssue] = useState<"denied" | "error">()
  const [busy, setBusy] = useState(false)
  const [refresh, setRefresh] = useState(0)
  useEffect(() => {
    let timer: number
    let pending: AbortController | undefined
    let closed = false
    async function read() {
      if (closed || pending) return
      window.clearTimeout(timer)
      pending = new AbortController()
      setBusy(true)
      let delay = 45_000
      try {
        if (schedules) {
          const data = await listSchedules(organisationId, actorId)
          if (closed) return
          if (!data) throw Error()
          setRules(data)
          setIssue(undefined)
          timer = window.setTimeout(whenVisible, 15_000)
          return
        }
        const result = await fetch(`/workspace/${organisationId}/tasks/refresh`, {
          method: "POST", headers: { "x-crossclause-actor": actorId }, cache: "no-store",
          signal: AbortSignal.any([pending.signal, AbortSignal.timeout(20_000)]),
        })
        if (result.status === 404) {
          if (!closed) {
            setSnapshot(undefined)
            setIssue("denied")
          }
          return
        }
        if (!result.ok) throw Error()
        const data: CentreSnapshot = await result.json()
        if (closed) return
        setIssue(undefined)
        setSnapshot(data)
        if (data.tasks.some(task => task.jobs?.some(activeJob))) delay = 2_000
        else if (data.tasks.some(task => task.openCalls || (task.remaining.length && !task.jobs))) delay = 6_000
      } catch {
        if (closed) return
        setSnapshot(undefined)
        setRules(undefined)
        setIssue("error")
      } finally {
        if (!closed) {
          pending = undefined
          setBusy(false)
        }
      }
      timer = window.setTimeout(whenVisible, delay)
    }
    function whenVisible() {
      if (!document.hidden) void read()
    }
    void read()
    document.addEventListener("visibilitychange", whenVisible)
    window.addEventListener("focus", whenVisible)
    return () => {
      closed = true
      pending?.abort()
      window.clearTimeout(timer)
      document.removeEventListener("visibilitychange", whenVisible)
      window.removeEventListener("focus", whenVisible)
    }
  }, [actorId, organisationId, refresh, schedules])

  function switchView(showRules: boolean) {
    if (schedules === showRules) return
    setIssue(undefined)
    setSnapshot(undefined)
    setRules(undefined)
    setSchedules(showRules)
  }

  return <section className="tc" data-task-centre="">
    <header className="tc-heading">
      <div><h1>{t("title")}</h1><p><LockKeyhole size={14} aria-hidden="true" />{t("private")}</p></div>
      <div>{snapshot && <small>{t("updated", { time: format.dateTime(new Date(snapshot.asOf), { timeStyle: "medium" }) })}</small>}
        <Button type="button" size="sm" variant="outline" data-centre-refresh="" disabled={busy} onClick={() => setRefresh(n => n + 1)}>
          <RefreshCw data-icon="inline-start" className={busy ? "motion-safe:animate-spin" : undefined} />{t("refresh")}
        </Button>
      </div>
    </header>
    <div className="tc-views">
      <Button type="button" size="sm" variant={schedules ? "ghost" : "secondary"} aria-pressed={!schedules}
        onClick={() => switchView(false)}><ListChecks data-icon="inline-start" />{t("list")}</Button>
      <Button type="button" size="sm" variant={schedules ? "secondary" : "ghost"} aria-pressed={schedules}
        data-schedules="" onClick={() => switchView(true)}><CalendarClock data-icon="inline-start" />{t("schedule.title")}</Button>
    </div>
    {schedules ? rules ? <ScheduleList actorId={actorId} rules={rules} scheduleId={scheduleId}
      reload={() => setRefresh(n => n + 1)} /> :
      <div role="status" className="tc-blank">{t(issue ? "schedule.loadError" : "schedule.loading")}</div>
      : snapshot ? <TaskList org={organisationId} snapshot={snapshot} jobId={jobId} actorId={actorId}
      reload={() => setRefresh(n => n + 1)} /> :
      <div role="status" className="tc-blank">{t(issue ?? "loading")}</div>}
  </section>
}
