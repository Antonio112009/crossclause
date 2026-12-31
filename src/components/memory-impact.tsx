// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useRef, useState } from "react"
import { ArrowLeft, ArrowRight, ArrowUpRight, Check, ChevronDown, FileText, LockKeyhole, Network, Search, Sparkles } from "lucide-react"
import { useLocale, useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import type { ProfileFact } from "@/lib/memory-dashboard"
import type { ImpactAnchor, ImpactClause, ImpactFact, ImpactPassage, ImpactResponse, ImpactScan, RunImpact } from "@/lib/memory-impact"
import { FactText, Version } from "./memory-facts"
import { ImpactReportView } from "./memory-impact-report"
import "./memory-impact.css"

export function impactTarget({ projectId, contractId, id, version }: Omit<ProfileFact, "history">): ImpactFact {
  return { projectId, contractId, fact: { id, version } }
}
const money = (value: number) => "£" + (value / 100).toFixed(2)
const related = (item: ImpactClause) => !!(item.tests.length || item.terms.length)
const anchor = ({ projectId, contractId, revision, clause }: ImpactClause): ImpactAnchor =>
  ({ projectId, contractId, revision, clause })

export function matchCount(scan: ImpactScan) {
  const clauses = scan.agreements.flatMap(row => row.clauses.filter(related))
  return { documents: new Set(clauses.map(row => row.contractId)).size, clauses: clauses.length }
}

function Picker({ scan, selection, select }: {
  scan: ImpactScan; selection: ImpactClause[]; select: (next: ImpactClause[]) => void
}) {
  const t = useTranslations("memoryDashboard.impact")
  const matches = matchCount(scan)
  const [manual, setManual] = useState(!matches.clauses)
  const [filter, setFilter] = useState("")
  const query = filter.trim().toLowerCase()
  const groups = scan.agreements.flatMap(item => {
    const clauses = item.clauses.filter(c => (manual || related(c)) &&
      [c.title, c.number, ...c.tests, ...c.terms, item.title, item.project].some(s => s.toLowerCase().includes(query)))
    return clauses.length || item.missing.length ? [{ item, clauses }] : []
  })
  return <div className="md-stack">
    <div className="md-row md-between"><h2>{t("found", matches)}</h2>
      <label className="md-check"><input type="checkbox" data-mi-all="" checked={manual}
        onChange={e => setManual(e.target.checked)} />{t("manual")}</label>
    </div>
    <label className="md-search"><Search size={16} aria-hidden="true" />
      <input type="search" placeholder={t("find")} aria-label={t("find")} value={filter}
        onChange={e => setFilter(e.target.value)} />
    </label>
    {!groups.length && <p className="md-panel">{t("empty")}</p>}
    {groups.map(({ item, clauses }) => <article className="md-panel" key={item.contractId} data-mi-agreement={item.contractId}>
      <header className="md-agreement">
        <h3 className="md-row"><FileText size={17} aria-hidden="true" /><bdi>{item.title}</bdi></h3>
        <p className="md-meta"><bdi>{item.project}</bdi> · r{item.revision}</p>
      </header>
      {item.missing.map((test, index) => <p key={index} className="md-warning">{t("missing", { test })}</p>)}
      {clauses.map(clause => {
        const chosen = selection.includes(clause)
        return <div className="mi-option" key={clause.clause} data-chosen={chosen}>
          <label className="md-check">
            <input type="checkbox" data-mi-clause={clause.clause} checked={chosen} disabled={!chosen && selection.length >= 8}
              onChange={() => select(chosen ? selection.filter(row => row !== clause) : [...selection, clause])} />
            <span><strong>{clause.number} · <bdi>{clause.title}</bdi></strong>
              {clause.tests.map((test, i) => <span key={i} className="md-meta">{t("test")} · <bdi>{test}</bdi></span>)}
              {!!clause.terms.length && <span className="md-meta">{t("wording")} · {clause.terms.join(", ")}</span>}
            </span>
          </label>
          <a href={clause.href} target="_blank" rel="noopener noreferrer" className="md-link" aria-label={t("open", { number: clause.number })}>
            <ArrowUpRight size={17} aria-hidden="true" />
          </a>
        </div>
      })}
    </article>)}
  </div>
}

function Passages({ rows }: { rows: ImpactPassage[] }) {
  const t = useTranslations("memoryDashboard.impact")
  const byKey = new Map(rows.map(row => [row.key, row]))
  return <section className="md-panel">
    <header className="md-agreement"><h2>{t("included", { count: rows.length })}</h2>
      <p className="md-meta">{t("dependency")}</p></header>
    {rows.map(row => <article className="md-entry" key={row.key} data-mi-passage={row.key}>
      <div className="md-row md-between">
        <a className="md-link" href={row.href} target="_blank" rel="noopener noreferrer">
          <bdi>{row.contract} · r{row.revision}</bdi><ArrowUpRight size={15} aria-hidden="true" /></a>
        <span className="md-kind">{t(row.root ? "selected" : "linked")}</span>
      </div>
      <h3>{row.number} · <bdi>{row.title}</bdi></h3>
      <p dir="auto" className="mi-clause">{row.text}</p>
      {row.links.map(({ to, type }) => {
        const target = byKey.get(to)!
        return <a className="md-link" key={to + type} href={target.href} target="_blank" rel="noopener noreferrer">
          <ArrowRight size={15} aria-hidden="true" />
          <bdi>{target.contract} · {target.number} · {target.title}</bdi>
        </a>
      })}
    </article>)}
  </section>
}

type Props = { scan: ImpactScan; fact: ProfileFact; name: string; run: RunImpact; close: () => void }
export function MemoryImpact({ scan, fact, name, run, close }: Props) {
  const t = useTranslations("memoryDashboard.impact")
  const m = useTranslations("memoryDashboard")
  const ct = useTranslations("contractTests")
  const locale = useLocale() === "ru" ? "ru" : "en-GB"
  const [selection, select] = useState(() => {
    const linked = scan.agreements.flatMap(row => row.clauses.filter(c => c.tests.length))
    return linked.length <= 8 ? linked : []
  })
  const [response, receive] = useState<ImpactResponse>()
  const [pending, setPending] = useState<"pricing" | "running" | "saving">()
  const top = useRef<HTMLHeadingElement>(null)
  const target = impactTarget(fact)
  const quote = response?.status === "preview" ? response : null
  const report = response?.status === "analysed" ? response : null
  const saved = response?.status === "saved" ? response : null
  const error = response && response.status !== "scanned" && response.status !== "analysed" &&
    response.status !== "saved" && response.status !== "preview" ? response : null

  useEffect(() => {
    top.current?.focus({ preventScroll: true })
    top.current?.scrollIntoView({ block: "start" })
  }, [response])

  async function analyse() {
    if (pending || !selection.length) return
    setPending(quote ? "running" : "pricing")
    const request = { ...target, roots: selection.map(anchor), locale } as const
    receive(await run({ action: "analyse", request, ...(quote && { approval: quote.approval }) }))
    setPending(undefined)
  }
  async function accept() {
    if (pending || !report?.ticket) return
    setPending("saving")
    receive(await run({ action: "accept", target, ticket: report.ticket }))
    setPending(undefined)
  }
  return <div className="md-stack mi-root">
    <div className="md-row md-between">
      <h2 tabIndex={-1} ref={top} className="md-row"><Network size={20} aria-hidden="true" />{t("title")}</h2>
      <Button type="button" data-mi-close="" variant="outline" onClick={close}>
        <ArrowLeft data-icon="inline-start" aria-hidden="true" />{t("back")}
      </Button>
    </div>
    <section className="md-panel md-entry">
      <h3 dir="auto">{name}</h3>
      <div className="mi-delta">
        {scan.previous ? <div><strong>{t("previous")}</strong> · <Version fact={scan.previous} />
          <FactText fact={scan.previous} /></div> : <p className="md-meta">{t("currentOnly")}</p>}
        <ArrowRight size={18} aria-hidden="true" />
        <div><strong>{t("current")}</strong> · <Version fact={scan.current} /><FactText fact={scan.current} /></div>
      </div>
    </section>
    {error && <div role="alert" className="md-warning" data-mi-error={error.status}>
      <p>{error.status === "denied" ? t("denied") : error.status === "size" ? t("size") : ct("error." + error.status)}</p>
      {error.pence !== undefined && <strong>{m("charged", { cost: money(error.pence) })}</strong>}
    </div>}
    {pending && <p role="status" className="md-notice">{t(pending)}</p>}
    {saved ? <section className="md-panel md-entry" role="status" data-mi-saved="">
      <h2 className="md-row"><Check size={20} aria-hidden="true" />{t("saved")}</h2>
      <p>{t("unchangedTests")}</p>
      {saved.revisions.map(revision => {
        const agreement = scan.agreements.find(row => row.contractId === revision.contractId)
        const href = agreement?.clauses[0]?.href.split("?")[0]
        return href && <a key={revision.contractId} className="md-link" href={href + "#checks"}
          target="_blank" rel="noopener noreferrer">{agreement?.title} · r{revision.revision}
          <ArrowUpRight size={15} aria-hidden="true" /></a>
      })}
    </section> : report ? <ImpactReportView report={report} accept={accept} close={close} /> :
      <div className="md-layout">
        {quote ? <Passages rows={quote.passages} /> :
          <Picker scan={scan} selection={selection} select={next => { select(next); receive(undefined) }} />}
        <aside className="md-panel md-side md-stack">
          {quote ? <>
            <h3>{m("estimate")}</h3>
            <div className="md-row md-between"><strong>{m("maximum")}</strong>
              <b data-mi-total="">{money(quote.maxPence)}</b></div>
            <div className="md-receipt">
              <strong>{quote.provider} · {quote.model}</strong>
              <p>{quote.origin} · {quote.depth}</p>
              <p className="md-meta">{m("retention", { bytes: quote.bytes, days: quote.retentionDays })}</p>
              <details><summary><ChevronDown size={14} aria-hidden="true" />{m("payload")}</summary>
                <pre data-mi-payload="" tabIndex={0}>{quote.instructions}{"\n\n"}{quote.input}</pre>
              </details>
            </div>
            <p className="md-meta">{t("terms")}</p>
            <Button data-mi-confirm="" type="button" onClick={() => void analyse()}>
              <Sparkles data-icon="inline-start" aria-hidden="true" />{t("confirm", { cost: money(quote.maxPence) })}
            </Button>
            <Button type="button" variant="outline" onClick={() => receive(undefined)}>{m("cancel")}</Button>
          </> : <>
            <h2>{t("scope", { count: selection.length })}</h2>
            <p>{t("hint")}</p>
            {selection.map(row => <button type="button" className="md-action" key={row.href}
              onClick={() => select(selection.filter(item => item !== row))}>
              <span>{row.number} · {row.title}</span><span>{t("remove")}</span>
            </button>)}
            <Button type="button" data-mi-preview="" disabled={!selection.length} onClick={() => void analyse()}>
              {m("preview")}<ArrowRight data-icon="inline-end" aria-hidden="true" />
            </Button>
            <p className="md-meta"><LockKeyhole size={14} aria-hidden="true" />{t("private")}</p>
          </>}
        </aside>
      </div>}
  </div>
}
