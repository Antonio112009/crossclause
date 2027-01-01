// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useRef, useState } from "react"
import { ArrowLeft, BellRing, CalendarClock, CheckCircle2, LoaderCircle, Pause, RefreshCw, Workflow } from "lucide-react"
import { useFormatter, useLocale, useTranslations } from "next-intl"
import { ExactRequest } from "@/components/plan-exact-request"
import { Button } from "@/components/ui/button"
import { automationRuns, type AutomationCommand, type AutomationList, type AutomationPreview } from "@/lib/playbook-automation"
import { agreementKey, type Agreement, type DashboardBook } from "@/lib/playbook-dashboard"
import { automatePlaybook } from "./actions"

export function AutomationPanel({ organisationId, actorId, book, agreements, close }: {
  organisationId: string; actorId: string; book: DashboardBook; agreements: Agreement[]; close: () => void
}) {
  const t = useTranslations("playbooks.automation")
  const dash = useTranslations("playbooks.dashboard")
  const watch = useTranslations("playbooks.watch")
  const plan = useTranslations("reviewPlan")
  const role = useTranslations("contractAttack")
  const fmt = useFormatter()
  const locale = useLocale() === "ru" ? "ru" : "en-GB"
  const cost = (pence: number) => fmt.number(pence / 100, { style: "currency", currency: "GBP" })
  const playbook = { id: book.id, version: book.version }
  const [data, setData] = useState<AutomationList>()
  const [selected, setSelected] = useState("")
  const [example, setExample] = useState("")
  const [cap, setCap] = useState("0")
  const [runs, setRuns] = useState(5)
  const [busy, setBusy] = useState(true)
  const [error, setError] = useState("")
  const [offer, setOffer] = useState<AutomationPreview>()
  const [expired, setExpired] = useState(false)
  const lock = useRef(false)
  const price = useRef<HTMLHeadingElement>(null)
  const project = data?.projects.find(p => p.projectId === selected) ??
    data?.projects.find(p => data.rules.some(r => r.projectId === p.projectId && r.enabled)) ?? data?.projects[0]
  const projectId = project?.projectId ?? ""
  const rule = data?.rules.find(r => r.projectId === projectId)
  const sample = agreements.find(a => agreementKey(a) === example) ?? agreements.find(a => a.projectId === projectId) ?? agreements[0]
  const runPence = /^\d{1,9}$/.test(cap) ? Number(cap) : -1
  const valid = !!project && runPence >= 0 && runPence <= project.runPence

  useEffect(() => {
    let cancelled = false
    automatePlaybook(organisationId, actorId, { action: "list", playbook: { id: book.id, version: book.version } })
      .catch(() => ({ status: "unavailable" as const })).then(result => {
        if (cancelled) return
        if (result.status === "ok") setData(result)
        else setError(result.status)
        setBusy(false)
      })
    return () => { cancelled = true }
  }, [actorId, organisationId, book.id, book.version])

  useEffect(() => {
    if (!offer) return
    price.current?.focus()
    const timer = setTimeout(() => setExpired(true), Math.max(0, offer.expires - Date.now()))
    return () => clearTimeout(timer)
  }, [offer])

  async function submit(command: AutomationCommand) {
    if (lock.current || busy) return
    lock.current = true
    setBusy(true)
    setError("")
    const result = await automatePlaybook(organisationId, actorId, command)
      .catch(() => ({ status: "unavailable" as const }))
    setOffer(undefined)
    if (result.status === "ok") {
      setData(result)
      setSelected(projectId)
    } else if (result.status === "preview") {
      setExpired(false)
      setOffer(result)
    } else {
      if (result.status === "denied" || command.action !== "preview") setData(undefined)
      setError(result.status)
    }
    setBusy(false)
    lock.current = false
  }

  return <section className="pd-stack pd-review pa-panel" data-pa-ready={data && !busy ? "" : undefined} aria-busy={busy}>
    <div className="pd-line pd-between">
      <Button variant="ghost" data-pa-back="" disabled={busy} onClick={close}>
        <ArrowLeft data-icon="inline-start" />{dash("back")}
      </Button>
      <Button variant="outline" disabled={busy} onClick={() => submit({ action: "list", playbook })}>
        <RefreshCw data-icon="inline-start" />{dash("refresh")}
      </Button>
    </div>
    <header>
      <h1>{t("title")}</h1>
      <div className="pd-hint"><Workflow size={16} />{book.name} · v{book.version} · {plan("role")} · {role(book.role)}</div>
    </header>
    {data && !project && <p className="pd-surface pd-pad">{t("noProject")}</p>}
    {project && data && <>
      <div className="pd-surface pd-pad pd-stack">
        <label className="pd-book">{t("project")}
          <select data-pa-project="" value={projectId} disabled={busy || !!offer} onChange={event => {
            setSelected(event.target.value)
            setExample("")
            setCap("0")
            setError("")
          }}>
            {data.projects.map(p => <option key={p.projectId} value={p.projectId}>
              {p.name}{data.rules.some(r => r.enabled && r.projectId === p.projectId) ? " · " + t("active") : ""}
            </option>)}
          </select>
        </label>
        <div className="pa-explain">
          <CalendarClock size={18} /><p>{t("scope")}</p>
          <BellRing size={18} /><p>{t("alerts")}</p>
        </div>
        <details>
          <summary>{dash("requirements", { count: book.criteria?.length ?? 1 })}</summary>
          <ol>{(book.criteria ?? [book.goal]).map((text, i) => <li key={i} dir="auto">{text}</li>)}</ol>
        </details>
      </div>
      {rule && !offer && <section className="pd-surface pd-pad pd-stack" data-pa-rule={projectId}>
        <div className="pd-line pd-between">
          <h2 className="pd-line" role="status">
            {rule.enabled && <CheckCircle2 size={18} />}
            {rule.state === "running" && !rule.enabled ? t("stopping") :
              rule.state === "empty" ? t("empty") : watch("state." + rule.state)}
          </h2>
          {rule.enabled && <Button variant="outline" data-pa-disable="" disabled={busy}
            onClick={() => submit({ action: "disable", projectId, playbook, version: rule.version })}>
            <Pause data-icon="inline-start" />{watch("disable")}
          </Button>}
        </div>
        <dl className="pa-stats">
          <div><dt>{t("left")}</dt><dd>{rule.remaining} / {rule.runs}</dd></div>
          <div><dt>{t("queued")}</dt><dd>{rule.queued}</dd></div>
          <div><dt>{t("perCheck")}</dt><dd>{cost(rule.runPence)}</dd></div>
          <div><dt>{t("spent")}</dt><dd>{cost(rule.spentPence)}</dd></div>
        </dl>
        {rule.last && <p className="pd-hint">{t("last")} · {rule.last.title} · {plan("rev", { revision: rule.last.revision })}</p>}
        {rule.enabled && <small>{t("stopHint")}</small>}
      </section>}
      {!rule?.enabled && rule?.state !== "running" && !offer && <section className="pd-surface pd-pad pd-stack">
        <h2>{t("settings")}</h2>
        {!sample ? <p>{t("noSample")}</p> : <>
          <label className="pd-book">{t("sample")}
            <select data-pa-sample="" value={agreementKey(sample)} disabled={busy}
              onChange={event => { setExample(event.target.value); setError("") }}>
              {agreements.map(a => <option key={agreementKey(a)} value={agreementKey(a)}>
                {a.title} · {a.project} · {plan("rev", { revision: a.revision })}
              </option>)}
            </select>
          </label>
          <div className="pa-limits">
            <label className="pd-book">{watch("runs")}
              <select data-pa-runs="" value={runs} disabled={busy} onChange={event => setRuns(Number(event.target.value))}>
                {automationRuns.map(n => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>
            <label className="pd-book">{watch("cap")}
              <input data-pa-cap="" value={cap} disabled={busy} aria-invalid={!valid} inputMode="numeric" maxLength={9}
                onChange={event => { setCap(event.target.value); setError("") }} />
            </label>
          </div>
          <p className="pd-hint">{watch("zero")} {dash("runLimit", { cost: cost(project.runPence) })} · {dash("monthly", { cost: cost(project.monthlyPence) })}</p>
          {!valid && <p role="alert">{t("capError", { cost: cost(project.runPence) })}</p>}
          <div className="pd-line pd-between">
            <strong aria-live="polite">{valid && watch("total", { cost: cost(runs * runPence) })}</strong>
            <Button disabled={busy || !valid} data-pa-preview="" onClick={() => submit({
              action: "preview", projectId, playbook, version: rule?.version ?? 0, runs, runPence, locale,
              sample: { projectId: sample.projectId, contractId: sample.contractId, revision: sample.revision },
            })}>{watch("preview")}</Button>
          </div>
        </>}
      </section>}
      {offer && sample && <section className="pd-surface pd-pad pd-stack">
        <div className="pd-line pd-between">
          <h2 ref={price} tabIndex={-1}>{t("exposure")}</h2>
          <strong className="pd-price">{cost(runs * runPence)}</strong>
        </div>
        <div>
          <strong>{t("allowance", { runs, cost: cost(runPence) })}</strong>
          <p className="pd-hint">{dash("runLimit", { cost: cost(project.runPence) })} · {dash("monthly", { cost: cost(project.monthlyPence) })}</p>
        </div>
        <div className="pd-box">
          <h3>{watch("sample", { cost: cost(offer.quote.maxPence) })}</h3>
          <small>{sample.title} · {sample.project} · {plan("rev", { revision: sample.revision })}</small>
          <ExactRequest call={offer.quote} />
        </div>
        <p>{t("consent")} {watch("consent")}</p>
        {!offer.ticket ? <p role="alert">{watch("limitError")}</p> :
          expired ? <p role="alert">{dash("status.expired")}</p> :
          <small>{dash("expires", { time: fmt.dateTime(new Date(offer.expires), { timeStyle: "medium" }) })}</small>}
        <div className="pd-line pd-between">
          <Button variant="outline" disabled={busy} onClick={() => setOffer(undefined)}>{watch("adjust")}</Button>
          <Button data-pa-enable="" disabled={busy || !offer.ticket || expired}
            onClick={() => submit({ action: "enable", projectId, playbook, ticket: offer.ticket })}>{watch("enable")}</Button>
        </div>
      </section>}
    </>}
    {busy && <p className="pd-hint" role="status"><LoaderCircle size={16} className="motion-safe:animate-spin" />{t("loading")}</p>}
    {error && <p role="alert">{dash("status." + error)}</p>}
  </section>
}
