// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useId, useLayoutEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { useLocale, useTranslations } from "next-intl"
import {
  ArrowRight, ArrowUpRight, CircleAlert, CircleHelp, ChevronRight, GitBranch, Layers, ListChecks, LoaderCircle,
  Minus, MonitorCheck, Pin, Play, Search, ShieldCheck, TrendingDown, TrendingUp, X,
} from "lucide-react"
import { SemanticReview } from "./semantic-review"
import { Button } from "@/components/ui/button"
import { diffClauseWording } from "@/lib/clause-wording-diff"
import { contractLink } from "@/lib/contract-links"
import { scenarioCatalogue, searchScenarios } from "@/lib/scenario-catalogue"
import {
  scenarioIds, scenarioVersion, type ScenarioAnswer, type ScenarioChange, type ScenarioFinding, type ScenarioId,
  type ScenarioLibraryProps, type ScenarioLink, type ScenarioReading, type ScenarioReport, type ScenarioRole,
  type ScenarioSettings,
} from "@/lib/scenarios"

const symbols = {
  new: CircleAlert, weaker: TrendingDown, remaining: CircleAlert, resolved: TrendingUp, stronger: TrendingUp,
  steady: Minus, review: CircleHelp, unverified: CircleHelp, failed: CircleAlert, initial: ListChecks,
} satisfies Record<ScenarioChange, typeof CircleAlert>

function linksFor(finding: ScenarioFinding) {
  return [...finding.before?.evidence ?? [], ...finding.after?.evidence ?? [], ...finding.paths.flat()]
}

function priority(finding: ScenarioFinding | undefined, stale: boolean) {
  if (stale) return 0
  if (!finding) return 8
  if ((finding.tentative ?? finding.change) === "new") return 1
  if ((finding.tentative ?? finding.change) === "weaker") return 2
  if (finding.after?.coverage === "conflict" || finding.change === "failed") return 3
  if (finding.after?.coverage === "exposed") return 4
  if (finding.paths.length) return 5
  return finding.after?.coverage === "protected" ? 7 : 6
}

function WordingLink({ href, link }: { href: string; link: ScenarioLink }) {
  const t = useTranslations("scenarioLibrary")
  return <a href={contractLink(href, { revision: link.revision, clause: link.clause })}
    target="_blank" rel="noopener noreferrer" aria-label={t("openClause", { label: link.label, revision: link.revision })}>
    <bdi>{link.label}</bdi> <ArrowUpRight aria-hidden="true" />
  </a>
}

function highlightedQuote(item: ScenarioReading["evidence"][number], side: "before" | "after",
  reading: ScenarioReading, opposite?: ScenarioReading) {
  const matches = (entry: typeof item) => entry.clause === item.clause && entry.aspect === item.aspect
  const other = opposite?.evidence.filter(matches)
  if (other?.length !== 1 || reading.evidence.filter(matches).length !== 1 || item.quote === other[0].quote) return item.quote
  const changes = diffClauseWording(item.quote, other[0].quote)
  if (!changes) return item.quote
  return changes.map((part, index) => part.added ? null : part.removed
    ? <mark key={index} data-side={side}>{part.value}</mark> : part.value)
}

function Reading({ href, side, reading, revision, opposite }: {
  href: string; side: "before" | "after"; reading: ScenarioReading; revision: number; opposite?: ScenarioReading
}) {
  const t = useTranslations("scenarioLibrary")
  return <section className="scenario-reading" data-reading={side} data-coverage={reading.coverage}>
    <header>
      <h5>{t(side, { revision })}</h5>
      <span>{t(`coverage.${reading.coverage}`)}</span>
    </header>
    {reading.evidence.map((item, index) => <div key={index} data-evidence={item.kind}>
      <WordingLink href={href} link={item} />
      <blockquote dir="auto">{highlightedQuote(item, side, reading, opposite)}</blockquote>
      <p className="scenario-small">
        {t(`signal.${item.kind}`)}
        {item.aspect && " · " + t(`aspect.${item.aspect}`)}
        {item.days !== undefined && " · " + t(item.clock ?? "days", { count: item.days })}
      </p>
    </div>)}
    {!reading.evidence.length && <p className="scenario-small">{t("noEvidence")}</p>}
  </section>
}

function Verdict({ finding }: { finding: ScenarioFinding }) {
  const t = useTranslations("scenarioLibrary")
  return finding.tentative ? t("conditional", { finding: t(`change.${finding.tentative}`) }) : t(`change.${finding.change}`)
}

function Comparison({ href, report, finding }: { href: string; report: ScenarioReport; finding: ScenarioFinding }) {
  const t = useTranslations("scenarioLibrary")
  const paths = finding.paths.filter(([source, next]) => {
    const reading = source.revision === report.baseline ? finding.before : finding.after
    return next || !reading?.evidence.some(item => item.clause === source.clause && item.quote === source.excerpt)
  })
  const Icon = symbols[finding.change]
  return <section className="scenario-comparison" data-scenario-result={finding.id} data-revision={report.revision}
    data-baseline={report.baseline} data-change={finding.change} data-reason={finding.reason}>
    <div className="scenario-verdict">
      <Icon className="size-5 shrink-0" aria-hidden="true" />
      <div>
        <h4><Verdict finding={finding} /></h4>
        <p>{finding.reason === "adverse" && finding.id === "unpaid" && report.role === "supplier"
          ? t(finding.after?.evidence.some(item => item.kind === "exposure" && item.aspect === "usage") ? "earlyUse" : "optionalPayment")
          : t(`reason.${finding.reason}`)}</p>
      </div>
    </div>
    <div className="scenario-evidence">
      {finding.before && <Reading side="before" href={href} reading={finding.before} opposite={finding.after} revision={report.baseline} />}
      {finding.after && <Reading side="after" href={href} reading={finding.after} opposite={finding.before} revision={report.revision} />}
    </div>
    {!!paths.length && <section className="scenario-paths">
      <h4><GitBranch className="size-4" aria-hidden="true" />{t("paths")}</h4>
      <p className="scenario-small">{t("pathsHelp")}</p>
      {paths.map((path, index) => path.length > 0 && <div key={index} data-impact-path={path[0].revision}>
        <span className="scenario-small">{t("revision", { revision: path[0].revision })}</span>
        {path.map((link, i) => <span key={i}>
          {i > 0 && <ArrowRight className="size-3.5" aria-hidden="true" />}
          <WordingLink href={href} link={link} />
        </span>)}
        {path[0].excerpt && <blockquote dir="auto">{path[0].excerpt}</blockquote>}
      </div>)}
    </section>}
  </section>
}

function Status({ id, finding, affected, settings }: {
  id: ScenarioId; finding?: ScenarioFinding; affected: boolean; settings: ScenarioSettings
}) {
  const t = useTranslations("scenarioLibrary")
  if (settings.answers[id] === "no") return <span>{t("excluded")}</span>
  if (affected) return <span data-change="review"><CircleAlert aria-hidden="true" />{t("recheck")}</span>
  if (!finding) return <span>{t(settings.answers[id] === "unknown" ? "unanswered" : "included")}</span>
  const Icon = symbols[finding.change]
  return <span data-change={finding.change}><Icon aria-hidden="true" /><Verdict finding={finding} /></span>
}

export function ScenarioLibrary({ semantic, href, revision, unsaved, history, notice, settings, configure, run, busy, error, report, affected, stale }: ScenarioLibraryProps) {
  const locale = useLocale()
  const t = useTranslations("scenarioLibrary")
  const title = useId()
  const description = useId()
  const modal = useRef<HTMLDialogElement>(null)
  const list = useRef<HTMLUListElement>(null)
  // The inspector is hidden at tablet widths. Keep the modal in the themed workspace.
  const [host, setHost] = useState<Element | null>(null)
  const open = Boolean(host)
  const [query, setQuery] = useState("")
  const [filter, setFilter] = useState("")
  const [changes, setChanges] = useState(false)
  const [chosen, setChosen] = useState<ScenarioId>()
  const [invalidBaseline, setInvalidBaseline] = useState<string>()
  const { role, baseline, automatic, selected, answers } = settings
  const eligible = scenarioIds.filter(id => answers[id] !== "no")
  const included = eligible.filter(id => selected.includes(id))
  const blocked = busy || unsaved || invalidBaseline !== undefined

  useLayoutEffect(() => {
    if (!open) return
    const dialog = modal.current!
    dialog.showModal()
    return () => dialog.close()
  }, [open])

  useLayoutEffect(() => {
    if (report && list.current) list.current.scrollTop = 0
  }, [report])

  const items = !open ? [] : query.trim() ? searchScenarios(locale, role, query.trim()) : scenarioCatalogue(locale, role)
  const findings = new Map(report?.findings.map(item => [item.id, item]))
  const clauses = new Map<string, string>()
  const changed = new Set<ScenarioId>(affected)
  const hits = new Set<ScenarioId>()
  if (open && report) {
    for (const finding of report.findings) {
      if (finding.paths.length || ["new", "weaker", "resolved", "stronger", "review"].includes(finding.change)) changed.add(finding.id)
      for (const item of linksFor(finding)) {
        clauses.set(item.clause, item.label)
        if (item.clause === filter) hits.add(finding.id)
      }
    }
    for (const item of report.unmatched) clauses.set(item.clause, item.label)
  }
  const clause = clauses.has(filter) ? filter : ""
  const onlyChanges = changes && changed.size > 0
  const shown = items.filter(item => (!clause || hits.has(item.id)) && (!onlyChanges || changed.has(item.id)))
  if (report) {
    const rank = (id: ScenarioId) => priority(findings.get(id), affected.includes(id))
    shown.sort((a, b) => rank(a.id) - rank(b.id))
  }
  const active = shown.find(item => item.id === chosen) ?? shown[0]
  const finding = active && findings.get(active.id)
  const unmatched = report?.unmatched.filter(item => !clause || item.clause === clause)

  function edit(patch: Partial<ScenarioSettings>) {
    if (active) setChosen(active.id)
    if (patch.automatic === undefined) {
      setFilter("")
      setChanges(false)
    }
    configure({ ...settings, ...patch })
  }
  function compareWith(value: string) {
    const next = Number(value)
    if (!Number.isInteger(next) || next < 1 || next > revision) {
      setInvalidBaseline(value)
      return
    }
    setInvalidBaseline(undefined)
    if (next !== baseline) edit({ baseline: next })
  }
  function clearFilters() {
    setChanges(false)
    setFilter("")
    setQuery("")
  }
  function check(ids?: ScenarioId[]) {
    const requested = ids ?? included
    if (!requested.length || blocked) return
    if (requested.length > 1 || !active || !requested.includes(active.id)) {
      clearFilters()
      setChosen(requested.length === 1 ? requested[0] : undefined)
    } else setChosen(active.id)
    run(ids)
  }

  return <>
    <div className="scenario-launch">
      <Button type="button" variant="outline" aria-haspopup="dialog" aria-label={t("title")} aria-describedby={description}
        data-check-tool="scenarios" data-stale={stale} data-affected={affected.length} onClick={event => setHost(event.currentTarget.closest(".workspace") ?? document.body)}>
        <Layers data-icon="inline-start" aria-hidden="true" />
        <span>{t("title")}</span>
        {stale && affected.length > 0 && <span className="inspector-tab-count">{affected.length}</span>}
        <ChevronRight data-icon="inline-end" aria-hidden="true" />
      </Button>
      <p id={description} role="status">{busy ? t("running") : error ? t(`error.${error}`) :
        notice ? notice : report ? t("checked", { revision: report.revision }) : t("intro")}</p>
    </div>
    {host && createPortal(<dialog ref={modal} className="scenario-library" aria-labelledby={title} data-revision={revision}
      data-stale={stale} data-affected={affected.length}
      onCancel={event => { event.preventDefault(); setHost(null) }} onKeyDown={event => event.stopPropagation()}>
      <header className="scenario-top">
        <span className="scenario-emblem"><Layers aria-hidden="true" /></span>
        <div>
          <h2 id={title}>{t("title")}</h2>
          <p className="scenario-small">{t("collection", { version: scenarioVersion })}</p>
        </div>
        {history && <div className="scenario-history" onChangeCapture={() => {
          clearFilters()
          setChosen(undefined)
          setInvalidBaseline(undefined)
        }}>{history}</div>}
        <span className="scenario-cost"><MonitorCheck className="size-4" aria-hidden="true" />{t(semantic ? "optionalAi" : "cost")}</span>
        <Button size="icon" variant="ghost" type="button" aria-label={t("close")} title={t("close")} onClick={() => setHost(null)}>
          <X aria-hidden="true" />
        </Button>
      </header>
      <div className="scenario-settings">
        <label>{t("party")}
          <select disabled={busy} value={role} onChange={event => edit({ role: event.target.value as ScenarioRole })}>
            <option value="supplier">{t("supplier")}</option>
            <option value="client">{t("client")}</option>
          </select>
        </label>
        <label>{t("baseline")}
          <input type="number" min={1} max={revision} required aria-invalid={invalidBaseline !== undefined}
            disabled={busy} value={invalidBaseline ?? baseline} onChange={event => compareWith(event.target.value)} />
        </label>
        <span className="scenario-current">
          <ArrowRight className="size-4" aria-hidden="true" />{t("revision", { revision })}
          <Button type="button" variant="ghost" size="sm" aria-label={t("pin")} title={t("pin")}
            disabled={busy || (invalidBaseline === undefined && baseline === revision)} onClick={() => compareWith(String(revision))}>
            <Pin data-icon="inline-start" aria-hidden="true" />{t("pinShort")}
          </Button>
        </span>
        <label className="scenario-auto">
          <input type="checkbox" checked={automatic} onChange={event => edit({ automatic: event.target.checked })} />
          {t("auto")}
        </label>
      </div>
      <div className="scenario-announcement" role="status">
        {notice && !stale && !error && !busy && <p className="scenario-notice">{notice}</p>}
        {error && <p role="alert">{t(`error.${error}`)}</p>}
        {invalidBaseline !== undefined && <p>{t("invalid", { revision })}</p>}
        {unsaved && <p>{t("unsaved")}</p>}
        {busy ? <p>{t("running")}</p> : stale && <p>{t("stale", { revision: report?.revision ?? baseline, count: affected.length })}</p>}
      </div>
      <div className="scenario-workbench">
        <aside aria-label={t("library")}>
          <div className="scenario-filters">
            <div className="scenario-views">
              <Button type="button" variant="ghost" size="sm" aria-pressed={!onlyChanges}
                onClick={() => setChanges(false)}>{t("library")}</Button>
              <Button type="button" variant="ghost" size="sm" aria-label={t("changes")} aria-pressed={onlyChanges}
                disabled={!changed.size} onClick={() => setChanges(true)}>{t("changes")} · {changed.size}</Button>
            </div>
            <label className="scenario-search">
              <Search aria-hidden="true" />
              <input type="search" value={query} aria-label={t("search")} placeholder={t("search")}
                onChange={event => setQuery(event.target.value)} />
            </label>
            <select aria-label={t("clause")} disabled={!clauses.size} value={clause} onChange={event => setFilter(event.target.value)}>
              <option value="">{t("allClauses")}</option>
              {[...clauses].map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </select>
            <div className="scenario-selection">
              <Button type="button" size="sm" variant="ghost" disabled={busy || included.length === eligible.length}
                onClick={() => edit({ selected: eligible })}>{t("selectAll")}</Button>
              <Button type="button" size="sm" variant="ghost" disabled={busy || !included.length}
                onClick={() => edit({ selected: [] })}>{t("clear")}</Button>
            </div>
          </div>
          <ul ref={list}>
            {shown.map(item => <li key={item.id} data-scenario={item.id} data-active={active.id === item.id} data-answer={answers[item.id]}>
              <input type="checkbox" aria-label={t("include", { title: item.title })} checked={included.includes(item.id)}
                disabled={busy || answers[item.id] === "no"} onChange={event => {
                  const checked = event.target.checked
                  edit({ selected: scenarioIds.filter(id => id === item.id ? checked : selected.includes(id)) })
                  setChosen(item.id)
                }} />
              <button type="button" aria-current={active.id === item.id || undefined} onClick={() => setChosen(item.id)}>
                <strong>{item.title}</strong>
                <Status id={item.id} settings={settings} affected={affected.includes(item.id)} finding={findings.get(item.id)} />
              </button>
            </li>)}
          </ul>
        </aside>
        <div className="scenario-detail" key={active?.id} tabIndex={0}>
          {active ? <article data-scenario-detail={active.id}>
            <header>
              <h3>{active.title}</h3>
              <Button type="button" size="sm" variant="outline" disabled={blocked || answers[active.id] === "no"}
                onClick={() => check([active.id])}><Play data-icon="inline-start" aria-hidden="true" />{t("runOne")}</Button>
            </header>
            <div className="scenario-question">
              <div>
                <p>{active.question}</p>
                <p className="scenario-small">{t(`help.${answers[active.id]}`)}</p>
              </div>
              <select aria-label={t("applies")} disabled={busy} value={answers[active.id]}
                onChange={event => edit({ answers: { ...answers, [active.id]: event.target.value as ScenarioAnswer } })}>
                <option value="unknown">{t("unknown")}</option>
                <option value="yes">{t("yes")}</option>
                <option value="no">{t("no")}</option>
              </select>
            </div>
            <dl className="scenario-purpose">
              <div><dt><CircleAlert aria-hidden="true" />{t("risk")}</dt><dd>{active.risk}</dd></div>
              <div><dt><ShieldCheck aria-hidden="true" />{t("expected")}</dt><dd>{active.expected}</dd></div>
            </dl>
            {semantic && answers[active.id] !== "no" && <SemanticReview access={semantic} href={href} revision={revision}
              role={role} unsaved={unsaved} target={{ kind: "starter", id: active.id, version: scenarioVersion,
                answer: answers[active.id] === "yes" ? "yes" : "unknown" }} />}
            {report && finding ? <Comparison report={report} href={href} finding={finding} />
              : <p className="scenario-placeholder">{t(answers[active.id] === "no" ? "excluded" :
                selected.includes(active.id) ? "prompt" : "notSelected")}</p>}
          </article> : <div className="scenario-empty">
            <p>{t("noMatches")}</p><Button type="button" size="sm" variant="outline" onClick={clearFilters}>{t("reset")}</Button>
          </div>}
          {!!unmatched?.length && <section data-unmatched className="scenario-unmatched">
            <h4>{t("unmatched")}</h4><p className="scenario-small">{t("unmatchedHelp")}</p>
            <ul>{unmatched.map((link, index) => <li key={index}>
              <span className="scenario-small">{t("revision", { revision: link.revision })}</span>
              <WordingLink href={href} link={link} />
              {link.excerpt && <blockquote dir="auto">{link.excerpt}</blockquote>}
            </li>)}</ul>
          </section>}
        </div>
      </div>
      <footer>
        <p className="scenario-small">{t("limits")}</p>
        <div>
          <Button type="button" variant="outline" disabled={blocked || !eligible.length}
            onClick={() => check(eligible)}>{t("runAll")}</Button>
          <Button type="button" disabled={blocked || !included.length} onClick={() => check()} aria-label={t("run")}>
            {busy ? <LoaderCircle className="motion-safe:animate-spin" data-icon="inline-start" aria-hidden="true" />
              : <ListChecks data-icon="inline-start" aria-hidden="true" />}
            {t("run")} · {included.length}
          </Button>
        </div>
      </footer>
    </dialog>, host)}
  </>
}
