// SPDX-License-Identifier: AGPL-3.0-only
import { useCallback, useEffect, useRef, useState } from "react"
import { useFormatter, useLocale, useTranslations } from "next-intl"
import { ArrowLeft, BellRing, ChevronRight, CirclePause, Clock, LoaderCircle, RefreshCw } from "lucide-react"
import { playbookWatch } from "@/app/workspace/playbook-watch"
import type { PlanTarget } from "@/lib/chat-review-plan"
import type { Playbook } from "@/lib/agent-playbooks"
import { watchRuns, type PlaybookWatch, type WatchCommand, type WatchResult } from "@/lib/playbook-enforcement"
import type { IntelligenceAccess } from "./playbook-intelligence"
import { Button } from "./ui/button"
import { ExactRequest } from "./plan-exact-request"

export type Monitor = ReturnType<typeof usePlaybookMonitor>

// Poll only a visible private chat with an active grant. Reading a watch
// never prices a model request or advances the worker.
export function usePlaybookMonitor(target: PlanTarget | undefined, actorId: string, revision: number, visible: boolean) {
  const { organisationId, projectId, contractId } = target ?? {}
  const key = [organisationId, projectId, contractId, actorId].join("/")
  const [record, setRecord] = useState<{ key: string; watch: PlaybookWatch | null }>()
  const [error, setError] = useState(false)
  const latest = useRef(0)
  const changing = useRef<string | null>(null)
  const watch = record?.key === key ? record.watch : undefined
  const send = useCallback(async (command: WatchCommand): Promise<WatchResult> => {
    if (!organisationId || !projectId || !contractId) return { status: "denied" }
    const invoke = (operation: WatchCommand) => playbookWatch({ organisationId, projectId, contractId }, actorId, operation)
      .catch(() => ({ status: "unavailable" as const }))
    if (command.action === "preview") return invoke(command)
    if (changing.current === key) return { status: "busy" }
    const mutation = command.action !== "read"
    if (mutation) changing.current = key
    const id = ++latest.current
    const result = await invoke(command)
    // A lost response does not tell us whether a standing authorisation was
    // committed. Read it back instead of repeating the mutation.
    const actual = mutation && result.status !== "ok" ? await invoke({ action: "read" }) : result
    if (mutation && changing.current === key) changing.current = null
    if (id === latest.current) {
      if (actual.status === "ok") {
        setRecord({ key, watch: actual.watch })
        setError(false)
      } else {
        setError(true)
        setRecord(undefined)
      }
    }
    return result
  }, [organisationId, projectId, contractId, actorId, key])
  useEffect(() => {
    if (!visible || !contractId) return
    const refresh = () => { if (document.visibilityState !== "hidden") void send({ action: "read" }) }
    refresh()
    window.addEventListener("focus", refresh)
    return () => {
      if (changing.current !== key) latest.current++
      window.removeEventListener("focus", refresh)
    }
  }, [send, visible, contractId, revision, key])
  useEffect(() => {
    if (!watch?.enabled || !visible) return
    const timer = setInterval(() => {
      if (document.visibilityState !== "hidden") void send({ action: "read" })
    }, watch.state === "running" ? 5000 : 15000)
    return () => clearInterval(timer)
  }, [watch?.enabled, watch?.state, visible, send])
  return { send, watch, error }
}

const outstanding = (watch: PlaybookWatch) => watch.last?.findings.filter(f => f.verdict !== "supported").length ?? 0

export function WatchShortcut({ watch, revision, disabled, open }: {
  watch: PlaybookWatch; revision: number; disabled: boolean; open: () => void
}) {
  const t = useTranslations("playbooks.watch")
  if (!watch.enabled && (!watch.last || watch.last.revision !== revision) && watch.state === "disabled") return null
  const label = [(!watch.enabled || watch.last?.revision !== revision) && t("state." + watch.state),
    watch.last?.revision === revision && t("alerts", { count: outstanding(watch) })].filter(Boolean).join(" · ")
  return <Button type="button" size="sm" variant="ghost" disabled={disabled} title={label} onClick={open}>
    <BellRing data-icon="inline-start" /><span>{label}</span>
  </Button>
}

export function WatchSummary({ monitor, items, revision, show }: {
  monitor: Monitor; items: Playbook[]; revision: number
  show?: (item: Playbook, last: NonNullable<PlaybookWatch["last"]>) => void
}) {
  const t = useTranslations("playbooks.watch")
  const plan = useTranslations("reviewPlan")
  const fmt = useFormatter()
  const [stopping, setStopping] = useState(false)
  const [failed, setFailed] = useState(false)
  const { watch, send } = monitor
  if (monitor.error) return <Button size="sm" type="button" variant="outline" onClick={() => send({ action: "read" })}>
    <RefreshCw data-icon="inline-start" />{t("reload")}
  </Button>
  if (!watch) return null
  const item = items.find(p => p.id === watch.playbook.id && p.version === watch.playbook.version)
  const cost = (pence: number) => fmt.number(pence / 100, { style: "currency", currency: "GBP" })
  const { last } = watch
  async function stop(version: number) {
    setStopping(true)
    const result = await send({ action: "disable", version })
    setFailed(result.status !== "ok")
    setStopping(false)
  }
  return <section className="plan-history" data-pe-monitor={watch.state}>
    <strong className="pb-step"><Clock size={15} />{t("state." + watch.state)}</strong>
    <span dir="auto">{item?.name ?? t("unavailable")}</span>
    {watch.enabled && <small>{t("remaining", { count: watch.remaining, cost: cost(watch.runPence) })}</small>}
    {watch.due && <small>{t("due", { time: fmt.dateTime(new Date(watch.due), { dateStyle: "short", timeStyle: "medium" }) })}</small>}
    {watch.charge !== null && <small>{t("lastCost", { cost: cost(watch.charge) })}</small>}
    {last && <>
      <small>{plan("rev", { revision: last.revision })} · {t("alerts", { count: outstanding(watch) })}</small>
      {last.revision !== revision ? <strong>{t("outdated")}</strong> : item && show &&
        <Button size="sm" type="button" variant="outline" data-pe-results="" onClick={() => show(item, last)}>
          {t("results")}<ChevronRight data-icon="inline-end" />
        </Button>}
    </>}
    {failed && <p role="alert">{t("stopError")}</p>}
    <div className="plan-actions">
      {watch.enabled && <Button size="sm" variant="outline" type="button" data-pe-disable="" disabled={stopping}
        onClick={() => stop(watch.version)}><CirclePause data-icon="inline-start" />{t("disable")}</Button>}
      <Button size="icon-sm" variant="ghost" type="button" aria-label={t("reload")} disabled={stopping}
        onClick={() => send({ action: "read" })}><RefreshCw /></Button>
    </div>
  </section>
}

export function WatchEditor({ monitor, item, access, close }: {
  monitor: Monitor; item: Playbook; access: IntelligenceAccess; close: () => void
}) {
  const t = useTranslations("playbooks.watch")
  const plan = useTranslations("reviewPlan")
  const attack = useTranslations("contractAttack")
  const pb = useTranslations("playbooks")
  const locale = useLocale() === "ru" ? "ru" : "en-GB"
  const fmt = useFormatter()
  const cost = (value: number) => fmt.number(value / 100, { style: "currency", currency: "GBP" })
  const [runs, setRuns] = useState(1)
  const [cap, setCap] = useState("0")
  const [result, setResult] = useState<WatchResult>()
  const [busy, setBusy] = useState(false)
  const locked = useRef(false)
  const [version] = useState(monitor.watch?.version ?? 0)
  const { revision, route, depth } = access
  const selected = { id: item.id, version: item.version }
  const preview = result?.status === "preview" ? result : undefined
  const overLimit = preview && (!preview.ticket || preview.quote.maxPence > Number(cap))
  const stale = version !== (monitor.watch?.version ?? 0) || monitor.watch === undefined
  const valid = /^\d{1,9}$/.test(cap) && Number(cap) <= 100_000_000
  async function submit() {
    if (locked.current || stale || !valid || overLimit) return
    locked.current = true
    setBusy(true)
    const outcome = await monitor.send(preview ? { action: "enable", ticket: preview.ticket } : {
      action: "preview", version, runs, runPence: Number(cap),
      request: { action: "assess", playbook: selected, revision, route, depth, locale },
    })
    setBusy(false)
    locked.current = false
    if (outcome.status === "ok") close()
    else setResult(outcome)
  }
  return <section className="review-plan pb-library pi-panel" aria-label={t("title")} aria-busy={busy}>
    <header>
      <Button type="button" variant="ghost" size="icon-sm" aria-label={pb("back")} disabled={busy} onClick={close}><ArrowLeft /></Button>
      <h3>{t("title")}</h3>
    </header>
    <div className="plan-body" key={preview ? "preview" : "configure"}>
      <strong>{pb("active", { name: item.name, version: item.version })}</strong>
      <small>{plan("rev", { revision })} · {plan("role")} · {attack(item.role)}</small>
      <ol>{(item.criteria ?? [item.goal]).map((text, i) => <li key={i} dir="auto">{text}</li>)}</ol>
      <p>{t("scope")}</p>
      {monitor.watch?.enabled && <p className="plan-history">{t("replace")}</p>}
      {!preview && <fieldset className="pb-form" disabled={busy}>
        <label>{t("runs")}
          <select data-pe-runs="" value={runs} onChange={event => setRuns(Number(event.target.value))}>
            {watchRuns.map(n => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <label>{t("cap")}
          <input data-pe-cap="" inputMode="numeric" maxLength={9} value={cap} onChange={event => setCap(event.target.value)} />
        </label>
        <small>{t("zero")}</small>
      </fieldset>}
      {valid && <div className="plan-history">
        <span>{t("remaining", { count: runs, cost: cost(Number(cap)) })}</span>
        <strong>{t("total", { cost: cost(runs * Number(cap)) })}</strong>
      </div>}
      {preview && <>
        <strong>{t("sample", { cost: cost(preview.quote.maxPence) })}</strong>
        <ExactRequest call={preview.quote} />
        {overLimit ? <p role="alert">{t("limitError")}</p> : <p>{t("consent")}</p>}
      </>}
      {monitor.error && <Button size="sm" type="button" variant="outline" onClick={() => monitor.send({ action: "read" })}>
        {t("reload")}
      </Button>}
      {(stale || (result && !preview)) && <p role="alert">{stale ? t("stale") :
        result?.status === "budget" ? t("limitError") : t("failed")}</p>}
    </div>
    <footer>
      {preview && <Button size="sm" type="button" variant="ghost" disabled={busy}
        onClick={() => setResult(undefined)}>{t("adjust")}</Button>}
      <Button size="sm" type="button" data-pe-watch-preview={preview ? undefined : ""} data-pe-enable={preview ? "" : undefined}
        disabled={busy || !valid || stale || overLimit} onClick={submit}>
        {busy && <LoaderCircle className="motion-safe:animate-spin" />}{t(preview ? "enable" : "preview")}
      </Button>
    </footer>
  </section>
}
