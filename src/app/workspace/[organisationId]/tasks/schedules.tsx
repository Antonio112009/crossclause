// SPDX-License-Identifier: AGPL-3.0-only
import { useState } from "react"
import { useFormatter, useTranslations } from "next-intl"
import { ArrowUpRight, CalendarClock, CircleHelp, FileText, LockKeyhole, PauseCircle, Pencil, Power } from "lucide-react"
import { decideSchedule, disableSchedule, previewSchedule } from "@/app/workspace/agent-schedule"
import { ScheduleEditor, ScheduleQuote, useScheduleLabels } from "@/components/schedule-editor"
import { Button, buttonVariants } from "@/components/ui/button"
import type { SchedulePreview, ScheduleResult, ScheduleSummary } from "@/lib/agent-schedule"

type Preview = Extract<SchedulePreview, { status: "preview" }> & { edit: boolean }
type Controls = { actorId: string; reload: () => void }

function State({ rule }: { rule: ScheduleSummary }) {
  const { t } = useScheduleLabels()
  if (!rule.request || !rule.settings) return <span className="tc-state">
    <LockKeyhole size={15} aria-hidden="true" />{t("unreadable")}
  </span>
  const Icon = rule.pending ? CircleHelp : rule.enabled ? CalendarClock : PauseCircle
  return <span className="tc-state" data-status={rule.pending ? "decision" : undefined}>
    <Icon size={15} aria-hidden="true" />{t(rule.pending ? "pending" : rule.enabled ? "on" : "off")}
  </span>
}

function ScheduleDetails({ rule, actorId, reload }: Controls & { rule: ScheduleSummary }) {
  const { t, cost, timing, approval, used } = useScheduleLabels()
  const plan = useTranslations("reviewPlan")
  const centre = useTranslations("taskCentre")
  const fmt = useFormatter()
  const when = (value: string) => fmt.dateTime(new Date(value), { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" }) + " UTC"
  const [busy, setBusy] = useState(false)
  const [preview, setPreview] = useState<Preview>()
  const [error, setError] = useState<ScheduleResult["status"]>()
  const { organisationId, projectId, contractId, id, version, session, request, settings, pending } = rule
  const readable = request !== null && settings !== null
  const root = `/workspace/${organisationId}`
  const target = { organisationId, projectId, contractId }

  async function act(action: "edit" | "preview" | "skip" | "approve" | "disable") {
    if (busy || (!readable && action !== "disable") || (action === "approve" && (!preview || preview.edit)) ||
      (!pending && action !== "disable" && action !== "edit")) return
    setError(undefined)
    setBusy(true)
    setPreview(undefined)
    try {
      if (action === "edit" || action === "preview") {
        const result = await previewSchedule(organisationId, actorId, id, version, action === "edit" ? undefined : pending?.id)
        if (result.status === "preview") {
          setPreview({ ...result, edit: action === "edit" })
          return
        }
        setError(result.status)
      } else {
        const result = action === "disable" ? await disableSchedule(organisationId, actorId, id, version)
          : await decideSchedule(organisationId, actorId, id, version, pending!.id, action === "approve" ? preview!.quote.approval : null)
        if (!("id" in result)) setError(result.status)
      }
    } catch {
      setError("unavailable")
    } finally {
      setBusy(false)
    }
    reload()
  }

  return <article className="tc-detail tc-rule" data-schedule-id={id} data-schedule-enabled={rule.enabled}
    id="schedule-detail" tabIndex={-1} aria-busy={busy} aria-label={rule.contract}>
    <header>
      <State rule={rule} />
      <h2>{rule.contract}</h2>
      <p>{rule.project} · {centre("session", { name: session })}</p>
      {readable ? <>
        <p dir="auto">{request.goal}</p>
        <p>{request.steps.map(kind => plan("kind." + kind)).join(" → ")}</p>
      </> : <p data-schedule-unreadable="" role="status">{t("recreate")}</p>}
      <a href={`${root}/projects/${projectId}/contracts/${contractId}` + (readable ? "" : "#chat")} target="_blank" rel="noopener noreferrer"
        className={buttonVariants({ variant: "outline", size: "sm" })}>
        {centre("document")}<ArrowUpRight data-icon="inline-end" />
      </a>
    </header>
    {error && <p data-schedule-error="" role="alert">{t("errors." + error)}</p>}
    {readable && pending && !preview?.edit && <section className="tc-job">
      <h3>{t("waiting", { revision: pending.revision })}</h3>
      <p>{t("reason." + pending.reason)}</p>
      {!preview && pending.maxPence !== null && <p>{t("estimate", { price: cost(pending.maxPence) })}</p>}
      {preview && <ScheduleQuote request={preview.request} quote={preview.quote} session={session} />}
      <div className="tc-actions">
        {preview ? <Button type="button" disabled={busy} onClick={() => act("approve")} data-schedule-approve="">
          {t("approve", { price: cost(preview.quote.maxPence) })}
        </Button> : <Button type="button" disabled={busy} onClick={() => act("preview")} data-schedule-preview="">{t("preview")}</Button>}
        <Button type="button" variant="outline" disabled={busy} data-schedule-skip="" onClick={() => act("skip")}>{t("skip")}</Button>
      </div>
    </section>}
    <section>
      <h3>{readable ? timing(settings) : t(rule.enabled ? "on" : "off")}</h3>
      {readable && rule.enabled && <p>{rule.editDue && <>{t("editDue", { time: when(rule.editDue) })}<br /></>}
        {rule.nextRun ? t("next", { time: when(rule.nextRun) }) : !rule.editDue && t("awaitEdit")}</p>}
      {rule.outcome && <p role="status" data-schedule-outcome={rule.outcome}>
        {t("outcome." + rule.outcome)}{rule.lastTrigger && <> · {t("trigger." + rule.lastTrigger)}</>}
        {rule.lastAt && <> · {when(rule.lastAt)}</>}
      </p>}
      {rule.lastJob && <a className={buttonVariants({ variant: "link", size: "sm" })}
        data-schedule-job="" href={`${root}/tasks?job=${rule.lastJob}`}>{t("lastJob")}<ArrowUpRight data-icon="inline-end" /></a>}
      <div className="tc-remaining">
        {readable && <>
          <strong>{approval(settings)}</strong>
          <p>{t("caps", { run: cost(settings.runPence), month: cost(settings.monthlyPence) })}</p>
        </>}
        <p>{used(rule)}</p>
      </div>
      <div className="tc-actions">
        {readable && (preview?.edit ? <Button type="button" variant="outline" disabled={busy} onClick={() => setPreview(undefined)}>{t("cancel")}</Button>
          : <Button type="button" variant="outline" data-schedule-edit="" disabled={busy} onClick={() => act("edit")}>
            <Pencil data-icon="inline-start" />{t(rule.enabled ? "edit" : "enable")}
          </Button>)}
        {rule.enabled && <Button type="button" variant="destructive" disabled={busy} data-schedule-disable="" onClick={() => act("disable")}>
          <Power data-icon="inline-start" />{t("disable")}
        </Button>}
      </div>
      {readable && <small>{t("change")}</small>}
      {readable && preview?.edit && <ScheduleEditor target={target} request={preview.request} quote={preview.quote}
        session={session} current={rule} pending={busy} setPending={setBusy} saved={() => { setPreview(undefined); reload() }} />}
    </section>
  </article>
}

export function ScheduleList({ rules, scheduleId, ...controls }: Controls & {
  rules: ScheduleSummary[]; scheduleId?: string
}) {
  const { t, timing } = useScheduleLabels()
  const [choice, setChoice] = useState(() => scheduleId ?? rules.find(item => item.pending)?.id ?? rules[0]?.id)
  const selected = choice ? rules.find(item => item.id === choice) : rules[0]

  if (!rules.length) return <div className="tc-blank" role="status"><CalendarClock aria-hidden="true" />
    <h2>{t(scheduleId ? "missing" : "empty")}</h2><p>{t("startHelp")}</p></div>
  return <div className="tc-grid tc-schedules">
    <div className="tc-queue">
      <ol aria-label={t("title")}>
        {rules.map(rule => <li key={rule.id} data-selected={rule === selected || undefined}>
          <button type="button" aria-pressed={rule === selected} data-schedule-select={rule.id}
            onClick={() => {
              setChoice(rule.id)
              requestAnimationFrame(() => {
                const detail = document.getElementById("schedule-detail")
                if (detail && (detail.parentElement?.clientWidth ?? 0) <= 840) detail.focus()
              })
            }}>
            <State rule={rule} />
            <strong className="tc-title" dir="auto">{rule.contract}</strong>
            <span className="tc-source"><FileText size={14} aria-hidden="true" /><span className="truncate">{rule.project}</span></span>
            <span className="tc-line">{rule.settings && rule.request ? timing(rule.settings) : t(rule.enabled ? "on" : "off")}</span>
          </button>
        </li>)}
      </ol>
    </div>
    {selected ? <ScheduleDetails {...controls} rule={selected}
      key={[selected.id, selected.version, selected.pending?.id, selected.revision, !!(selected.request && selected.settings)].join("/")} />
      : <p className="tc-blank" role="status">{t("missing")}</p>}
  </div>
}
