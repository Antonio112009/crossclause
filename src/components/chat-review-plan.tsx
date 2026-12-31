// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useLayoutEffect, useRef, useState } from "react"
import { ArrowDown, ArrowLeft, ArrowUp, Check, ChevronRight, LoaderCircle, Sparkles, Square } from "lucide-react"
import { useFormatter, useLocale, useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { planWithModel, reviewFromChat } from "@/app/workspace/chat-review-plan"
import { attackProfiles, type AttackProfile } from "@/lib/contract-attack"
import { planKinds, type PlanAdvice, type PlanCall, type PlanFailure, type PlanKind, type PlannerResponse,
  type PlanPreview, type PlanTarget, type ReviewPlanRequest } from "@/lib/chat-review-plan"
import { depthFor, modelFor, reasoningDepths, type ModelChatOptions, type ReasoningDepth } from "@/lib/model-chat"
import { suggestReviewSteps } from "@/lib/review-planner"
import type { Conversation } from "@/lib/document-conversation"
import "./chat-review-plan.css"

type Props = {
  initial: string
  target: PlanTarget
  revision: number
  conversation: string
  options?: ModelChatOptions
  initialRole: ReviewPlanRequest["role"]
  saved: boolean
  update: (conversation: Conversation) => void
  close: (submitted: boolean) => void
}

function ExactRequest({ call }: { call: PlanCall }) {
  const t = useTranslations("reviewPlan")
  const model = useTranslations("modelChat")
  return <div className="plan-call">
    <p>{call.provider} · {call.model} · {model(call.depth)}</p>
    <p>{call.origin}</p>
    <p>{t("disclosure", { bytes: call.bytes, days: call.retentionDays })}</p>
    <details>
      <summary>{t("preview")}</summary>
      <strong>{t("instructions")}</strong><pre>{call.instructions}</pre>
      <strong>{t("payload")}</strong><pre>{call.input}</pre>
    </details>
  </div>
}

const messages = {
  denied: "denied", budget: "budget", size: "size", expired: "expired", invalidPlan: "invalidPlan", invalidReview: "invalidReview",
  duplicate: "duplicate", uncertain: "uncertain", unavailable: "unavailable", stale: "changed", order: "expired",
  withheld: "denied", reviewScope: "reviewScope", retention: "retention",
} as const
const local = (kind: PlanKind) => kind === "integrity" || kind === "scenarios"

export function ChatReviewPlan({ initial, target, revision, conversation, options, saved, initialRole, update, close }: Props) {
  const locale = useLocale() === "ru" ? "ru" : "en-GB"
  const t = useTranslations("reviewPlan")
  const modelText = useTranslations("modelChat")
  const attack = useTranslations("contractAttack")
  const format = useFormatter()
  const cost = (value: number) => format.number(value / 100, { currency: "GBP", style: "currency" })
  const time = (date: string) => format.dateTime(new Date(date), { timeStyle: "medium" })
  const preset = modelFor("review", options?.routes)
  const models = options?.models.filter(m => m.id === preset || options.routes?.choices?.includes(m.id)) ?? []
  const allowed = models.length > 0 && !!options?.purposes.includes("review") &&
    options.fields.includes("document") && options.fields.includes("question")
  const [route, setRoute] = useState(preset)
  const model = models.find(m => m.id === route)
  const [depth, setDepth] = useState<ReasoningDepth>(depthFor("review", options?.routes))
  const [goal, setGoal] = useState(initial.trim() ? initial : t(allowed ? "defaultGoal" : "localGoal"))
  const [role, setRole] = useState(initialRole)
  const [profile, setProfile] = useState<AttackProfile>("difficult")
  const [steps, setSteps] = useState<PlanKind[]>(() => initial.trim() ? suggestReviewSteps(initial, allowed)
    : planKinds.filter(kind => allowed || local(kind)))
  const [custom, setCustom] = useState(false)
  const [advice, setAdvice] = useState<PlanAdvice[]>([])
  const [adviceQuote, setAdviceQuote] = useState<Extract<PlannerResponse, { status: "preview" }>>()
  const [planningCost, setPlanningCost] = useState<number>()
  const [quote, setQuote] = useState<PlanPreview>()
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
  const paid = steps.some(kind => !local(kind))
  const routeReady = allowed && model && (depth === "auto" || model.reasoning)
  const adviceRequest = { conversation, revision, goal, locale, route, depth } as const
  const request: ReviewPlanRequest = { conversation, revision, goal, locale, profile, role, steps, ...(paid && { route, depth }) }
  const available = [...steps, ...planKinds.filter(kind => (allowed || local(kind)) && !steps.includes(kind))]
  const running = !!quote && busy
  const spent = finished.reduce((sum, pence) => sum + pence, 0)
  const remaining = quote?.quotes.slice(finished.length + (running ? 1 : 0)).reduce((sum, step) => sum + step.maxPence, 0)
  const problem = failure && messages[failure.status as keyof typeof messages]

  // No timers or background workers can advance a run. Leaving the panel
  // cancels the continuation, while an admitted request may still settle.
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
  useLayoutEffect(() => {
    if (stale) {
      halted.current = true
      setFailure({ status: "stale" })
    }
  }, [stale])
  useLayoutEffect(() => {
    if (quote && finished.length) scroll.current?.querySelector('[data-current="true"]')?.scrollIntoView({ block: "nearest" })
    else if (scroll.current) scroll.current.scrollTop = 0
  }, [quote, adviceQuote, finished.length])

  function select(chosen: PlanKind[]) {
    setSteps(chosen)
    setCustom(true)
    setFailure(undefined)
  }
  function move(index: number, offset: number) {
    const reordered = steps.slice()
    reordered.splice(index + offset, 0, ...reordered.splice(index, 1))
    select(reordered)
  }
  function reset() {
    setFailure(undefined)
    setQuote(undefined)
    setAdviceQuote(undefined)
    setFinished([])
    setStopping(false)
    halted.current = false
  }
  async function perform(action: "plan" | "price" | "next" | "all") {
    if (locked.current || halted.current || !live.current || stale) return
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
          setAdvice(response.steps)
          select(response.steps.map(step => step.kind))
        } else setFailure(response)
        return
      }
      if (action === "price") {
        const response = await reviewFromChat(target, request)
        if (!live.current || halted.current) return
        if (response.status === "preview") setQuote(response)
        else setFailure(response.status === "completed" ? { status: "invalid" } : response)
        return
      }
      if (!quote) return
      for (let index = finished.length; index < steps.length; index++) {
        if (!live.current || halted.current) return
        if (Date.now() >= Date.parse(quote.expires)) {
          setFailure({ status: "expired" })
          return
        }
        const result = await reviewFromChat(target, request, { index, approval: quote.approval })
        if (!live.current) return
        setUpdated(new Date().toISOString())
        if (result.status !== "completed") {
          setFailure(result.status === "preview" ? { status: "invalid" } : result)
          return
        }
        if (result.conversation.id !== conversation) {
          setFailure({ status: "withheld" })
          return
        }
        update(result.conversation)
        setFinished(prior => [...prior, result.pence])
        if (halted.current || index === steps.length - 1) {
          close(true)
          return
        }
        if (action === "next") return
        // Let a pending Stop, revision change or tab switch take effect before dispatch.
        await new Promise(resolve => setTimeout(resolve, 100))
        if (live.current && halted.current) { close(true); return }
      }
    } catch {
      if (live.current) setFailure({ status: running || action === "next" || action === "all" || adviceQuote ? "uncertain" : "unavailable" })
    } finally {
      locked.current = false
      if (live.current) setBusy(false)
    }
  }
  function stop() {
    halted.current = true
    if (busy) setStopping(true)
    else close(finished.length > 0)
  }
  return <section className="review-plan" data-review-plan="" aria-label={t("title")}>
    <header>
      <Button size="icon-sm" variant="ghost" type="button" aria-label={t("close")} disabled={busy} onClick={stop}><ArrowLeft /></Button>
      <h3>{t("title")}</h3>
      <small>{t("rev", { revision: initialRevision.current })}</small>
    </header>
    <div className="plan-body" ref={scroll}>
      {planningCost !== undefined && <p className="plan-info">{t("adviceCost", { cost: cost(planningCost) })}</p>}
      {adviceQuote ? <>
        <p>{t("adviceHelp")}</p>
        <strong>{t("est", { cost: cost(adviceQuote.maxPence) })}</strong>
        <ExactRequest call={adviceQuote} />
      </> : quote ? <div data-plan-quote="">
        <p className="plan-goal">{goal}</p>
        <div className="plan-total">
          <span>{t("max")}</span>
          <strong data-plan-total="" data-pence={quote.maxPence}>{cost(quote.maxPence)}</strong>
        </div>
        <p className="plan-info">{attack(role)} · {t("expiry", { time: time(quote.expires) })}</p>
        {quote.runPence !== undefined && <p className="plan-info">{t("runLimit", { cost: cost(quote.runPence) })}</p>}
        {quote.quotes.map(({ kind, call, maxPence }, index) => {
          const current = index === finished.length
          const done = index < finished.length
          return <section className="plan-quoted" key={kind} data-current={current && !failure}>
            <div className="plan-line">
              <span className="plan-number">{done ? <Check size={14} /> : index + 1}</span>
              <h4>{t("kind." + kind)}</h4>
              <strong data-plan-price={kind} data-pence={maxPence}>{cost(done ? finished[index] : maxPence)}</strong>
            </div>
            <small>{t(done ? "done" : failure ? current ? "incomplete" : "skipped" : current && running ? "loading" : "pending")} · {t(call ? "documentInput" : "localInput")}</small>
            {kind === "attack" && <p>{attack("profiles." + profile + ".name")}</p>}
            {call && <ExactRequest call={call} />}
          </section>
        })}
        <p className="plan-info">{t("guidedHint")} {paid && t("costHint")}</p>
      </div> : <>
        <label className="plan-goal-label">{t("goal")}
          <textarea data-plan-goal="" rows={3} value={goal} placeholder={t("example")} disabled={busy || stale} maxLength={6000}
            onChange={event => {
              setGoal(event.target.value)
              setFailure(undefined)
              if (!custom || advice.length) {
                setSteps(suggestReviewSteps(event.target.value, allowed))
                setCustom(false)
              }
              setAdvice([])
            }} />
        </label>
        <div className="plan-actions">
          <Button type="button" variant="outline" size="sm" disabled={busy || !goal.trim() || stale} onClick={() => {
            setSteps(suggestReviewSteps(goal, allowed)); setAdvice([]); setCustom(false); setFailure(undefined)
          }}>{t("useLocal")}</Button>
          {allowed && <Button type="button" variant="secondary" size="sm" data-plan-advise=""
            disabled={busy || !goal.trim() || !routeReady || stale} onClick={() => perform("plan")}>
            <Sparkles data-icon="inline-start" />{t("advise")}</Button>}
        </div>
        {!allowed && <p className="plan-info">{t("localOnly")}</p>}
        <fieldset className="plan-steps" disabled={busy || stale}>
          <legend>{t(advice.length ? "advised" : "steps")}</legend>
          {available.map((kind, index) => {
            const checked = steps.includes(kind)
            const name = t("kind." + kind)
            return <div key={kind} data-selected={checked}>
              <label>
                <input type="checkbox" data-plan-step={kind} checked={checked} aria-label={t("select", { name })}
                  onChange={() => select(checked ? steps.filter(item => item !== kind) : [...steps, kind])} />
                <span>{checked && (index + 1) + ". "}{name}
                  <small>{advice.find(step => step.kind === kind)?.reason ?? t("hint." + kind)}</small>
                </span>
              </label>
              {checked && steps.length > 1 && <div className="plan-order">
                <Button type="button" size="icon-xs" variant="ghost" aria-label={t("up", { name })} disabled={!index} onClick={() => move(index, -1)}><ArrowUp /></Button>
                <Button type="button" size="icon-xs" variant="ghost" aria-label={t("down", { name })} disabled={index === steps.length - 1} onClick={() => move(index, 1)}><ArrowDown /></Button>
              </div>}
            </div>
          })}
        </fieldset>
        {!steps.length && <p>{t("choose")}</p>}
        <fieldset className="plan-settings" disabled={busy}>
          <legend>{t("settings")}</legend>
          <label>{t("role")}
            <select value={role} onChange={event => setRole(event.target.value === "client" ? "client" : "supplier")}>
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
      {failure && <p role="alert">{t(problem ?? "failed")} {quote && failure.pence !== undefined && t("charge", { cost: cost(failure.pence) })}</p>}
      {quote && <div className="plan-progress" role="status" aria-live="polite">
        <span>{t("spent")} <strong>{cost(spent + (failure?.pence ?? 0))}</strong></span>
        {running && <span>{t("inFlight")} <strong>{cost(quote.quotes[finished.length]?.maxPence ?? 0)}</strong></span>}
        {!failure && <span>{t("forecast")} <strong>{cost(remaining ?? 0)}</strong></span>}
        <small>{t("updated", { time: time(updated) })}</small>
      </div>}
      {failure && quote ? <div className="plan-actions">
        <Button size="sm" variant="outline" type="button" onClick={stop}>{t(finished.length ? "previous" : "close")}</Button>
        {!stale && <Button size="sm" type="button" onClick={() => {
          select(steps.slice(finished.length)); reset()
        }}>{t("newPlan")}</Button>}
      </div> : quote ? <>
        {running && <p role="status" className="plan-info">{stopping ? t("stopping") :
          t("step", { index: Math.min(finished.length + 1, steps.length), count: steps.length }) + " · " + t("stopHelp")}</p>}
        <div className="plan-actions">
          {!busy && <Button variant="outline" size="sm" type="button" data-plan-next="" onClick={() => perform("next")}>
            <ChevronRight data-icon="inline-start" />{t("next")}</Button>}
          {!busy && steps.length - finished.length > 1 && <Button size="sm" type="button" data-plan-run=""
            onClick={() => perform("all")}>{t(finished.length ? "remaining" : "run")}</Button>}
          {finished.length || busy ? <Button size="sm" variant="outline" type="button" data-plan-stop="" disabled={stopping} onClick={stop}>
            <Square data-icon="inline-start" />{t("stop")}</Button>
            : <Button variant="ghost" type="button" size="sm" onClick={reset}>{t("edit")}</Button>}
        </div>
      </> : adviceQuote ? <div className="plan-actions">
        <Button size="sm" type="button" variant="outline" disabled={busy} onClick={reset}>{t("edit")}</Button>
        <Button size="sm" type="button" disabled={busy || stale} data-plan-approve-advice="" onClick={() => perform("plan")}>{t("approveAdvice")}</Button>
      </div> : <Button size="sm" type="button" data-plan-preview="" disabled={busy || stale || !goal.trim() || !steps.length || (paid && !routeReady)}
        onClick={() => perform("price")}>{busy && <LoaderCircle data-icon="inline-start" className="animate-spin" />}{t(busy ? "pricing" : "price")}</Button>}
    </footer>
  </section>
}
