// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from "react"
import { useFormatter, useTranslations } from "next-intl"
import { ArrowUpRight, BookOpen, CheckCircle2, ChevronRight, CircleAlert, CircleDashed, Clock3, FileText,
  Layers, LockKeyhole, RefreshCw, Search, SquarePen, TrendingDown, Workflow } from "lucide-react"
import { Button, buttonVariants } from "@/components/ui/button"
import { playbookBatchLimit } from "@/lib/playbook-batch"
import { agreementKey, filters, playbookRows, type Agreement, type AgreementReview, type DashboardBook, type Filter,
  type PlaybookDashboardData, type PlaybookRow } from "@/lib/playbook-dashboard"
import { inspectAgreement, refreshPlaybooks } from "./actions"
import { AutomationPanel } from "./automation"
import { BatchReview } from "./recheck"
import { AgreementPanel } from "./review"
import "@/components/chat-review-plan.css"
import "@/components/agent-playbooks.css"
import "./dashboard.css"

const icons = { all: Layers, attention: CircleAlert, weaker: TrendingDown, pending: SquarePen, stale: Clock3, unchecked: CircleDashed }
type Scope = { organisationId: string; actorId: string }
type Screen = { mode: "review"; detail: AgreementReview } | { mode: "batch"; selection: Agreement[]; book: DashboardBook }
  | { mode: "automation"; book: DashboardBook }

function State({ row }: { row: PlaybookRow }) {
  const t = useTranslations("playbooks.dashboard")
  const { record, flags } = row
  const state = flags.weaker ? "weaker" : flags.stale ? "stale" : flags.attention ? "attention" :
    flags.unchecked ? "unchecked" : "supported"
  const Icon = state === "supported" ? CheckCircle2 : icons[state]
  return <div className="pd-state">
    <strong data-state={state}><Icon size={15} />{t("state." + state)}</strong>
    {flags.pending && <strong data-state="pending"><SquarePen size={15} />{t("state.pending")}</strong>}
    {record && flags.attention && <small>{(["conflicts", "unclear", "missing", "local"] as const)
      .filter(kind => record[kind]).map(kind => t(kind, { count: record[kind] })).join(" · ")}</small>}
  </div>
}

function contractPath(organisationId: string, agreement: Agreement) {
  return `/workspace/${organisationId}/projects/${agreement.projectId}/contracts/${agreement.contractId}`
}

export function PlaybookDashboard({ organisationId, actorId, initial, initialBook, initialDetail }: Scope & {
  initial: PlaybookDashboardData; initialBook?: string; initialDetail?: AgreementReview
}) {
  const t = useTranslations("playbooks.dashboard")
  const automation = useTranslations("playbooks.automation")
  const plan = useTranslations("reviewPlan")
  const role = useTranslations("contractAttack")
  const fmt = useFormatter()
  const [data, setData] = useState<PlaybookDashboardData | null>(initial)
  const [active, setActive] = useState(initialBook ?? initial.books[0]?.id)
  const [query, setQuery] = useState("")
  const [filter, setFilter] = useState<Filter>("all")
  const [selected, setSelected] = useState<string[]>([])
  const [screen, setScreen] = useState<Screen | undefined>(initialDetail ? { mode: "review", detail: initialDetail } : undefined)
  const [time, setTime] = useState(0)
  const [loading, setLoading] = useState(false)
  const [concealed, conceal] = useState(false)
  const lock = useRef(false)
  const region = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLElement | null>(null)
  const book = data?.books.find(b => b.id === active)
  const rows = data && book ? playbookRows(data, book, time) : []
  const terms = query.trim().toLocaleLowerCase().split(/\s+/)
  const visible = rows.filter(({ agreement: a, flags }) => flags[filter] &&
    terms.every(word => (a.title + " " + a.project).toLocaleLowerCase().includes(word)))
  const chosen = rows.filter(item => selected.includes(agreementKey(item.agreement))).map(item => item.agreement)
  const back = () => void load()
  const scope = { organisationId, actorId }

  useEffect(() => {
    setTime(Date.now())
    const timer = setInterval(() => setTime(Date.now()), 15000)
    return () => clearInterval(timer)
  }, [])
  // Returning from an agreement or another tab can change the source
  // revision, grant or signed-in actor. Keep the selection only if unchanged.
  const regain = useEffectEvent(async () => {
    if (document.hidden || lock.current) return
    conceal(true)
    lock.current = true
    try {
      const next = await refreshPlaybooks(organisationId, actorId)
      if (!next || JSON.stringify(next) !== JSON.stringify(data)) {
        // A batch changes its own summary. Keep its receipt when the author
        // still has access to the same playbook and selected agreements.
        const keepBatch = screen?.mode === "batch" && next &&
          next.books.some(b => b.id === screen.book.id && b.version === screen.book.version) &&
          screen.selection.every(item => next.agreements.some(row =>
            agreementKey(row) === agreementKey(item) && row.revision === item.revision && row.canCheck &&
            (!screen.book.clientId || row.clientIds.includes(screen.book.clientId))))
        if (!keepBatch) setScreen(undefined)
        setSelected([])
        setData(next)
      }
    } catch {
      setData(null)
      setScreen(undefined)
      setSelected([])
    } finally {
      lock.current = false
      conceal(false)
    }
  })
  useEffect(() => {
    const visible = () => { if (!document.hidden) void regain() }
    const restored = (event: PageTransitionEvent) => { if (event.persisted) visible() }
    document.addEventListener("visibilitychange", visible)
    window.addEventListener("pageshow", restored)
    return () => {
      document.removeEventListener("visibilitychange", visible)
      window.removeEventListener("pageshow", restored)
    }
  }, [])
  useLayoutEffect(() => {
    if (screen) {
      region.current?.focus({ preventScroll: true })
      region.current?.scrollIntoView({ block: "start" })
    } else if (trigger.current) {
      const button = region.current?.querySelector<HTMLElement>(trigger.current.hasAttribute("data-pa-open")
        ? "[data-pa-open]" : '[data-pd-detail][data-id="' + trigger.current.dataset.id + '"]')
      const focus = button ?? region.current
      focus?.focus()
      trigger.current = null
    }
  }, [screen])

  async function load(agreement?: Agreement) {
    if (lock.current) return
    lock.current = true
    setLoading(true)
    try {
      if (agreement && book) {
        const detail = await inspectAgreement(organisationId, actorId, {
          contractId: agreement.contractId, projectId: agreement.projectId, playbook: { id: book.id, version: book.version },
        })
        if (detail) {
          setScreen({ mode: "review", detail })
          return
        }
      }
      const updated = await refreshPlaybooks(organisationId, actorId)
      setData(updated)
      setSelected([])
      setScreen(undefined)
    } catch {
      setData(null)
      setScreen(undefined)
    } finally {
      lock.current = false
      setLoading(false)
    }
  }

  function batch(selection: Agreement[]) {
    if (book && selection.length && selection.length <= playbookBatchLimit) setScreen({ mode: "batch", selection, book })
  }
  function toggle(id: string) {
    setSelected(previous => previous.includes(id) ? previous.filter(value => value !== id) :
      previous.length < playbookBatchLimit ? [...previous, id] : previous)
  }

  return <div className="pd" ref={region} tabIndex={-1} aria-busy={loading || concealed} hidden={concealed}>
    {screen?.mode === "batch" ? <BatchReview {...scope} {...screen} close={back} /> :
      screen?.mode === "automation" ? <AutomationPanel {...scope} book={screen.book} close={back}
        agreements={rows.filter(row => row.agreement.canCheck).map(row => row.agreement)} /> :
      screen?.mode === "review" ? <AgreementPanel {...scope} detail={screen.detail} close={back}
        href={contractPath(organisationId, screen.detail.agreement)}
        check={() => setScreen({ mode: "batch", book: screen.detail.book, selection: [screen.detail.agreement] })} /> :
        <div className="pd-stack" data-pd-ready={data && !loading ? "" : undefined}>
          <header className="pd-line pd-between">
            <div><h1>{t("title")}</h1><p className="pd-hint"><LockKeyhole size={14} />{t("private")}</p></div>
            <Button variant="outline" disabled={loading} onClick={() => load()}>
              <RefreshCw data-icon="inline-start" className={loading ? "motion-safe:animate-spin" : undefined} />{t("refresh")}
            </Button>
          </header>
          {!data ? <p className="pd-surface pd-pad" role="alert">{t("unavailable")}</p> :
            !data.books.length ? <div className="pd-surface pd-empty">
              <BookOpen size={28} /><h2>{t("empty")}</h2>
              <p>{data.agreements.length ? t("start") : t("create")}</p>
              <a className={buttonVariants()} href={data.agreements.length ?
                contractPath(organisationId, data.agreements[0]) + "#chat" : "/workspace/" + organisationId}>
                {t(data.agreements.length ? "openChat" : "projects")}<ArrowUpRight data-icon="inline-end" />
              </a>
            </div> : <>
              <section className="pd-surface pd-overview">
                <div className="pd-line pd-pad pd-between">
                  <label className="pd-book">{t("book")}
                    <select data-pd-book="" value={book?.id ?? ""} disabled={loading} onChange={event => {
                      setActive(event.target.value)
                      setSelected([])
                      setFilter("all")
                      setQuery("")
                    }}>
                      {!book && <option value="" disabled>{t("removed")}</option>}
                      {data.books.map(b => <option key={b.id} value={b.id}>{b.name} · v{b.version}</option>)}
                    </select>
                  </label>
                  {book && <div className="pd-scope">
                    <strong>{plan("role")} · {role(book.role)}</strong>
                    <details><summary>{t("requirements", { count: book.criteria?.length ?? 1 })}</summary>
                      <ol>{(book.criteria ?? [book.goal]).map((criterion, i) => <li key={i} dir="auto">{criterion}</li>)}</ol>
                    </details>
                  </div>}
                  {book && <Button variant="outline" data-pa-open="" disabled={loading} onClick={event => {
                    trigger.current = event.currentTarget
                    setScreen({ mode: "automation", book })
                  }}><Workflow data-icon="inline-start" />{automation("open")}</Button>}
                </div>
                {book && <div className="pd-counts" role="group" aria-label={t("filter")}>
                  {filters.map(value => {
                    const Icon = icons[value]
                    return <button key={value} type="button" data-pd-filter={value} aria-pressed={filter === value}
                      onClick={() => setFilter(value)}>
                      <span><Icon size={17} />{rows.filter(row => row.flags[value]).length}</span>{t("filterBy." + value)}
                    </button>
                  })}
                </div>}
              </section>
              {book && <section className="pd-surface">
                <div className="pd-tools pd-pad">
                  <label className="pd-search"><Search size={17} />
                    <input type="search" aria-label={t("search")} placeholder={t("search")} value={query}
                      onChange={event => setQuery(event.target.value)} />
                  </label>
                  <span aria-live="polite">{t("count", { count: visible.length, total: rows.length })}</span>
                  <Button variant="outline" disabled={!!chosen.length || !visible.some(row => row.agreement.canCheck)}
                    onClick={() => setSelected(visible.filter(row => row.agreement.canCheck).slice(0, playbookBatchLimit).map(row => agreementKey(row.agreement)))}>
                    {t("select", { count: Math.min(visible.filter(row => row.agreement.canCheck).length, playbookBatchLimit) })}
                  </Button>
                </div>
                {filter === "weaker" && <p className="pd-note">{t("comparison")}</p>}
                {!visible.length && <p className="pd-empty">{t("noMatch")}</p>}
                {visible.map(row => {
                  const { agreement, record } = row
                  const key = agreementKey(agreement)
                  const checked = selected.includes(key)
                  return <article key={key} className="pd-row" data-pd-row={agreement.contractId} data-project={agreement.projectId} data-selected={checked}>
                    <label className="pd-choice">
                      <input aria-label={t("pick", { name: agreement.title })} data-pd-select="" type="checkbox" checked={checked}
                        disabled={loading || !agreement.canCheck || (!checked && chosen.length >= playbookBatchLimit)}
                        onChange={() => toggle(key)} />
                    </label>
                    <div className="pd-contract">
                      <FileText size={20} />
                      <div><a href={contractPath(organisationId, agreement)} target="_blank" rel="noopener noreferrer">
                        {agreement.title}<ArrowUpRight size={13} /></a>
                        <small>{agreement.project} · {plan("rev", { revision: agreement.revision })}</small>
                        {!agreement.canCheck && <small>{t("noPermission")}</small>}
                      </div>
                    </div>
                    <State row={row} />
                    <div className="pd-date">{record?.at && record.revision && <>
                      <time dateTime={record.at}>{fmt.dateTime(new Date(record.at), { dateStyle: "medium" })}</time>
                      <small>{plan("rev", { revision: record.revision })}</small>
                    </>}</div>
                    <Button data-pd-detail="" data-id={key} variant="ghost" size="sm" disabled={loading}
                      aria-label={t("detailsFor", { name: agreement.title })} onClick={event => {
                        trigger.current = event.currentTarget
                        void load(agreement)
                      }}>{t("details")}<ChevronRight data-icon="inline-end" /></Button>
                  </article>
                })}
                <footer className="pd-line pd-between pd-pad pd-selection">
                  <div className="pd-line">
                    <strong>{t("selected", { count: chosen.length, limit: playbookBatchLimit })}</strong>
                    {!!chosen.length && <Button variant="link" size="sm" onClick={() => setSelected([])}>{t("clear")}</Button>}
                  </div>
                  <Button data-pd-preview="" disabled={!chosen.length || loading} onClick={() => batch(chosen)}>
                    {t("preview")}<ChevronRight data-icon="inline-end" />
                  </Button>
                </footer>
              </section>}
            </>}
        </div>}
  </div>
}
