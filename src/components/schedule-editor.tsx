// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useRef, useState } from "react"
import { useFormatter, useTranslations } from "next-intl"
import { ArrowLeft, ArrowUpRight, CalendarClock, CheckCircle2, LoaderCircle } from "lucide-react"
import { listSchedules, saveSchedule } from "@/app/workspace/agent-schedule"
import type { ScheduleResult, ScheduleSettings, ScheduleSummary } from "@/lib/agent-schedule"
import type { PlanPreview, PlanTarget, ReviewPlanRequest } from "@/lib/chat-review-plan"
import { Button, buttonVariants } from "./ui/button"
import { ExactRequest } from "./plan-exact-request"
import "./schedule-editor.css"

type Plan = { target: PlanTarget; request: ReviewPlanRequest; quote: PlanPreview; session: string }
const weekdays = [1, 2, 3, 4, 5, 6, 7]

export function useScheduleLabels() {
  const t = useTranslations("taskCentre.schedule")
  const fmt = useFormatter()
  const cost = (pence: number) => fmt.number(pence / 100, { style: "currency", currency: "GBP" })
  // 1 January 2024 was a Monday, matching the rule's ISO day numbering.
  const weekday = (day: number) => fmt.dateTime(new Date(Date.UTC(2024, 0, day)), { weekday: "long", timeZone: "UTC" })
  const quiet = (count: number) => count ? t("after", { count }) : t("off")
  return {
    t, cost, weekday, quiet,
    timing: ({ quietMinutes, frequency, weekday: day, time }: ScheduleSettings) => [
      quietMinutes && t("afterEdit", { delay: quiet(quietMinutes) }),
      frequency !== "none" && (frequency === "weekly" ? weekday(day) : t("daily")) + " · " + time + " UTC",
    ].filter(Boolean).join(" + "),
    approval: ({ permission, thresholdPence }: ScheduleSettings) => permission === "above"
      ? t("aboveLimit", { price: cost(thresholdPence) }) : t(permission),
    used: (rule: ScheduleSummary) => t("usage", { spent: cost(rule.spentPence), held: cost(rule.heldPence) }),
  }
}

export function ScheduleQuote({ request, quote, session }: Omit<Plan, "target">) {
  const { t, cost } = useScheduleLabels()
  const plan = useTranslations("reviewPlan")
  const attack = useTranslations("contractAttack")
  const fmt = useFormatter()
  return <section className="schedule-quote" data-schedule-quote="">
    <strong>{t("scope", { name: session, revision: request.revision })}</strong>
    <p dir="auto">{request.goal}</p>
    <p>{attack(request.role)}{request.steps.includes("attack") && <> · {attack("profiles." + request.profile + ".name")}</>}</p>
    <ol>{quote.quotes.map(({ kind, maxPence, call }, index) => <li key={kind}>
      <div><strong>{index + 1}. {plan("kind." + kind)}</strong><span>{cost(maxPence)}</span></div>
      {call ? <ExactRequest call={call} /> : <small>{plan("localInput")}</small>}
    </li>)}</ol>
    <strong>{t("estimate", { price: cost(quote.maxPence) })}</strong>
    <small>{plan("expiry", { time: fmt.dateTime(new Date(quote.expires), { timeStyle: "medium" }) })}</small>
  </section>
}

// Parse decimal input without rounding an invalid amount into a valid grant.
function pence(input: string) {
  const amount = /^(\d{1,7})(?:[.,](\d{1,2}))?$/.exec(input.trim())
  if (!amount) return NaN
  const value = Number(amount[1]) * 100 + Number((amount[2] ?? "").padEnd(2, "0"))
  return value <= 100_000_000 ? value : NaN
}

export function ScheduleEditor({ target, request, quote, session, current, saved, pending, setPending }: Plan & {
  current?: ScheduleSummary; saved: (id: string) => void; pending: boolean; setPending: (value: boolean) => void
}) {
  const { t, cost, weekday, quiet, used } = useScheduleLabels()
  const previous = current?.request ? current.settings : null
  const [quietMinutes, setQuiet] = useState(previous?.quietMinutes ?? 5)
  const [frequency, setFrequency] = useState(previous?.frequency ?? "none")
  const [day, setDay] = useState(previous?.weekday ?? 1)
  const [time, setTime] = useState(previous?.time ?? "09:00")
  const [permission, setPermission] = useState(previous?.permission ?? "always")
  const [run, setRun] = useState(String((previous?.runPence ?? quote.maxPence) / 100))
  const [month, setMonth] = useState(String((previous?.monthlyPence ?? quote.maxPence) / 100))
  const [threshold, setThreshold] = useState(String((previous?.thresholdPence ?? 0) / 100))
  const [consent, setConsent] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  useEffect(() => {
    form.current?.focus({ preventScroll: true })
    form.current?.scrollIntoView({ block: "start" })
  }, [])
  const [error, setError] = useState<ScheduleResult["status"]>()
  const runPence = pence(run)
  const monthlyPence = pence(month)
  const thresholdPence = permission === "above" ? pence(threshold) : 0
  const problem = !quietMinutes && frequency === "none" ? "noTrigger"
    : frequency !== "none" && !time ? "noTime"
    : ![runPence, monthlyPence, thresholdPence].every(Number.isFinite) ? "amount"
    : runPence > monthlyPence ? "limits" : thresholdPence > runPence ? "highThreshold" : null
  const external = quote.quotes.some(item => item.call)
  const exceeds = quote.maxPence > runPence ||
    quote.maxPence + (current?.spentPence ?? 0) + (current?.heldPence ?? 0) > monthlyPence

  async function save() {
    if (!consent || pending || problem) return
    setPending(true)
    setError(undefined)
    const settings: ScheduleSettings = {
      quietMinutes, frequency, time: time || "09:00", weekday: day, permission, thresholdPence, runPence, monthlyPence,
    }
    const result = await saveSchedule(target, request, quote.approval, settings, current?.version ?? 0, consent)
      .catch(() => ({ status: "unavailable" } as const))
    setPending(false)
    if (result.status === "saved") saved(result.id)
    else {
      setConsent(false)
      setError(result.status)
    }
  }

  return <form className="schedule-editor" aria-busy={pending} data-schedule-form="" tabIndex={-1}
    aria-label={t("title")} ref={form}
    onSubmit={event => { event.preventDefault(); void save() }}>
    <ScheduleQuote request={request} quote={quote} session={session} />
    {current && !previous && <p className="schedule-note">{t("fresh")}</p>}
    {current?.enabled && <p className="schedule-note">{t("replacing", { name: current.session })}</p>}
    <fieldset disabled={pending} onChange={() => { setConsent(false); setError(undefined) }}>
      <legend>{t("triggers")}</legend>
      <label>{t("quiet")}
        <select data-schedule-quiet="" value={quietMinutes} onChange={event => setQuiet(Number(event.target.value) as ScheduleSettings["quietMinutes"])}>
          {[0, 1, 5, 15, 60].map(n => <option key={n} value={n}>{quiet(n)}</option>)}
        </select>
      </label>
      <label>{t("frequency")}
        <select data-schedule-frequency="" value={frequency} onChange={event => setFrequency(event.target.value as ScheduleSettings["frequency"])}>
          <option value="none">{t("off")}</option><option value="daily">{t("daily")}</option><option value="weekly">{t("weekly")}</option>
        </select>
      </label>
      {frequency === "weekly" && <label>{t("weekday")}
        <select data-schedule-weekday="" value={day} onChange={event => setDay(Number(event.target.value))}>
          {weekdays.map(n => <option key={n} value={n}>{weekday(n)}</option>)}
        </select>
      </label>}
      {frequency !== "none" && <label>{t("time")}
        <input data-schedule-time="" type="time" value={time} required onChange={event => setTime(event.target.value)} />
      </label>}
    </fieldset>
    <fieldset disabled={pending} onChange={() => { setConsent(false); setError(undefined) }}>
      <legend>{t("budget")}</legend>
      <label>{t("run")}
        <input data-schedule-run="" inputMode="decimal" value={run} required aria-invalid={!Number.isFinite(runPence) || runPence > monthlyPence}
          onChange={event => setRun(event.target.value)} />
      </label>
      <label>{t("monthly")}
        <input data-schedule-monthly="" inputMode="decimal" value={month} required aria-invalid={!Number.isFinite(monthlyPence)}
          onChange={event => setMonth(event.target.value)} />
      </label>
      <small>{t("hardLimits")} {current && used(current)}</small>
      <label className="schedule-wide">{t("permission")}
        <select data-schedule-permission="" value={permission} onChange={event => setPermission(event.target.value as ScheduleSettings["permission"])}>
          <option value="always">{t("always")}</option><option value="above">{t("above")}</option><option value="automatic">{t("automatic")}</option>
        </select>
      </label>
      {permission === "above" && <label className="schedule-wide">{t("threshold")}
        <input data-schedule-threshold="" inputMode="decimal" required value={threshold}
          aria-invalid={!Number.isFinite(thresholdPence) || thresholdPence > runPence} onChange={event => setThreshold(event.target.value)} />
      </label>}
      {permission !== "always" && <small>{permission === "automatic" ? t("automaticHelp") :
        Number.isFinite(thresholdPence) && t("thresholdHelp", { price: cost(thresholdPence) })}</small>}
    </fieldset>
    {problem ? <p role="alert">{t(problem)}</p> : exceeds && <p className="schedule-note">{t("exceeds")}</p>}
    <small>{t("start")} {t(external ? "transfer" : "local")}</small>
    <label className="schedule-consent">
      <input data-schedule-consent="" type="checkbox" checked={consent} disabled={pending} required
        onChange={event => setConsent(event.target.checked)} />
      {t(permission === "always" ? "consent" : "consentAutomatic")}
    </label>
    {error && <p data-schedule-error="" role="alert">{t("errors." + error)}</p>}
    <Button type="submit" disabled={pending || !consent || !!problem} data-schedule-save="">
      {pending ? <LoaderCircle data-icon="inline-start" className="motion-safe:animate-spin" /> : <CalendarClock data-icon="inline-start" />}
      {t(current?.enabled ? "replace" : "save")}
    </Button>
  </form>
}

export function ScheduleFromPlan({ target, request, quote, actorId, session, back, close }: Plan & {
  actorId: string; back: () => void; close: () => void
}) {
  const { t } = useScheduleLabels()
  const plan = useTranslations("reviewPlan")
  const [current, setCurrent] = useState<ScheduleSummary | null | "error">()
  const [saved, setSaved] = useState<string>()
  const [pending, setPending] = useState(false)
  const { organisationId, projectId, contractId } = target
  useEffect(() => {
    let closed = false
    listSchedules(organisationId, actorId).catch(() => null).then(list => {
      if (!closed) setCurrent(list ? list.find(rule => rule.projectId === projectId && rule.contractId === contractId) ?? null : "error")
    })
    return () => { closed = true }
  }, [organisationId, actorId, projectId, contractId])

  return <section className="review-plan" data-review-plan="" aria-label={plan("schedule")}>
    <header>
      <Button size="icon-sm" variant="ghost" type="button" disabled={pending} aria-label={saved ? plan("close") : plan("title")}
        onClick={saved ? close : back}><ArrowLeft /></Button>
      <h3>{plan("schedule")}</h3>
    </header>
    <div className="plan-body">
      {saved ? <div role="status" className="schedule-saved">
        <CheckCircle2 aria-hidden="true" /><strong>{t("saved")}</strong><p>{t("manage")}</p>
        <a data-schedule-saved="" className={buttonVariants({ variant: "outline" })} target="_blank" rel="noopener noreferrer"
          href={`/workspace/${organisationId}/tasks?schedule=${saved}`}>{t("open")}<ArrowUpRight data-icon="inline-end" /></a>
        <Button type="button" variant="ghost" onClick={close}>{plan("close")}</Button>
      </div> : current === undefined ? <p role="status">{t("loading")}</p>
        : current === "error" ? <p role="alert" data-schedule-error="">{t("loadError")}</p>
        : <ScheduleEditor current={current ?? undefined} target={target} request={request} quote={quote} session={session}
          pending={pending} setPending={setPending} saved={setSaved} />}
    </div>
  </section>
}
