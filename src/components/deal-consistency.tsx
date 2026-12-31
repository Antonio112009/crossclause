// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useEffectEvent, useRef, useState } from "react"
import { useLocale, useTranslations } from "next-intl"
import { ArrowLeft, ArrowUpRight, FileCheck2, Files, LockKeyhole, Pencil, RefreshCw, ScanSearch, Trash2 } from "lucide-react"
import { Button } from "./ui/button"
import { DealSource, outdated, type Evidence } from "./deal-source"
import { DealResults } from "./deal-results"
import { DealResolution } from "./deal-resolution"
import { DealRecheck, type AcceptedDeal } from "./deal-recheck"
import { contractLink } from "@/lib/contract-links"
import { dealSourceLimit, dealTextLimit, successorSource, type DealDecision, type DealPlan, type DealProps, type DealResult, type DealSaved } from "@/lib/deal-consistency"
import { depthFor, modelFor, reasoningDepths, type ReasoningDepth } from "@/lib/model-chat"

function focus(id: string) {
  requestAnimationFrame(() => document.getElementById(id)?.focus())
}

export function DealConsistency({ href, initial, models, version, review, refresh, plan, decide }: DealProps) {
  const t = useTranslations("deal")
  const client = useTranslations("negotiation")
  const generator = useTranslations("companyExperience.generator")
  const semantic = useTranslations("semanticReview")
  const locale = useLocale() === "ru" ? "ru" : "en-GB"
  const [base, setBase] = useState(initial)
  const [sources, setSources] = useState<Evidence[]>([])
  const [editing, setEditing] = useState<number>()
  const [dirty, setDirty] = useState(false)
  const [editor, setEditor] = useState(0)
  const [route, setRoute] = useState(modelFor("review", models?.routes))
  const [depth, setDepth] = useState<ReasoningDepth>(depthFor("review", models?.routes))
  const [result, showResult] = useState<DealResult>()
  const [accepted, setAccepted] = useState<AcceptedDeal>()
  const [pending, setPending] = useState<"refresh" | "preparing" | "sending" | "resolving">()
  const [changed, setChanged] = useState(false)
  const [unavailable, setUnavailable] = useState(false)
  const locked = useRef(false)
  const { current } = base
  const choice = models?.models.find(model => model.id === route)
  const busy = !!pending
  const stale = sources.some(source => outdated(source, base))
  const privateDraft = dirty || editing !== undefined
  const remaining = sources.reduce((left, item, index) => index !== editing && "text" in item.input
    ? left - item.input.text.length : left, dealTextLimit)
  const ready = choice && sources.length > 0 && !privateDraft && !stale && !unavailable

  function setResult(value: DealResult | undefined) {
    setAccepted(undefined)
    showResult(value)
  }

  useEffect(() => {
    if (!privateDraft && !sources.length) return
    const confirm = (event: BeforeUnloadEvent) => event.preventDefault()
    window.addEventListener("beforeunload", confirm)
    return () => window.removeEventListener("beforeunload", confirm)
  }, [privateDraft, sources.length])

  async function check() {
    if (locked.current) return
    locked.current = true
    setPending("refresh")
    try {
      const next = await refresh().catch(() => null)
      setUnavailable(!next)
      if (!next) {
        setResult(undefined)
        return
      }
      const newDraft = next.current.revision !== current.revision || next.current.savedAt !== current.savedAt
      setBase(next)
      setChanged(newDraft)
      if (newDraft || sources.some(item => outdated(item, next))) setResult(undefined)
    } finally {
      setPending(undefined)
      locked.current = false
    }
  }

  const checkOnReturn = useEffectEvent(() => {
    if (document.visibilityState === "visible") void check()
  })
  useEffect(() => {
    const visible = () => checkOnReturn()
    document.addEventListener("visibilitychange", visible)
    return () => document.removeEventListener("visibilitychange", visible)
  }, [])

  async function assess(approval?: string) {
    if (!ready || !choice || locked.current) return
    locked.current = true
    setResult(undefined)
    setChanged(false)
    setPending(approval ? "sending" : "preparing")
    try {
      const outcome = await review({
        revision: current.revision, route, depth: choice.reasoning ? depth : "auto", locale,
        sources: sources.map(source => source.input),
      }, approval)
      setResult(outcome)
      if (outcome.status === "reviewed") focus("deal-findings")
      if (outcome.status === "preview") focus("deal-disclosure")
    } catch {
      setResult({ status: approval ? "uncertain" : "unavailable" })
    } finally {
      locked.current = false
      setPending(undefined)
    }
  }

  async function propose(selected: number[], approval?: string): Promise<DealPlan> {
    if (locked.current || !ready || result?.status !== "reviewed" || !result.resolution) return { status: "denied" }
    locked.current = true
    setPending("resolving")
    try {
      return await plan(result.resolution, selected, approval)
    } finally {
      locked.current = false
      setPending(undefined)
    }
  }

  async function saveDecision(input: DealDecision): Promise<DealSaved> {
    if (locked.current || !ready || result?.status !== "reviewed" || !result.resolution) return { status: "denied" }
    locked.current = true
    setPending("resolving")
    try {
      const outcome = await decide(input)
      if (outcome.status !== "saved" || !outcome.revision) return outcome
      const { revision, replay, targeted } = outcome
      const next = await refresh().catch(() => null)
      const updated = sources.map(item => {
        const input = successorSource(item.input, current.id)
        return input === item.input ? item : { ...item, input,
          version: item.version && { ...item.version, head: revision } }
      })
      const matches = next?.current.revision === revision && !updated.some(item => outdated(item, next))
      setSources(updated)
      if (next) setBase(next)
      setUnavailable(!next)
      setChanged(!!next && next.current.revision !== revision)
      showResult(matches && replay?.status === "reviewed" ? replay : undefined)
      setAccepted({ revision, targeted: targeted ?? [], before: result.findings,
        status: matches ? replay?.status : "withheld" })
      focus("deal-saved")
      return outcome
    } finally {
      locked.current = false
      setPending(undefined)
    }
  }

  function reset() {
    setEditing(undefined)
    setDirty(false)
    setEditor(value => value + 1)
    setResult(undefined)
  }

  function save(source: Evidence) {
    setSources(editing === undefined ? [...sources, source] : sources.map((item, i) => i === editing ? source : item))
    reset()
    focus("deal-list")
  }

  return <main className="deal-page">
    <header className="deal-row deal-space deal-mast">
      <div className="deal-row">
        <a className="deal-link" href={href}><ArrowLeft aria-hidden="true" />{client("back")}</a>
        {!unavailable && <strong dir="auto">{current.title}</strong>}
      </div>
      <span className="deal-row deal-caption"><LockKeyhole aria-hidden="true" />{t("private")}</span>
    </header>
    <div className="deal-width">
      <div className="deal-row deal-space">
        <h1>{t("title")}</h1>
        <Button variant="outline" data-deal-refresh="" disabled={busy} onClick={() => void check()}>
          <RefreshCw data-icon="inline-start" aria-hidden="true" />{t(pending === "refresh" ? "checking" : "refresh")}
        </Button>
      </div>
      <p className="deal-intro">{t("intro")}</p>
      {unavailable ? <p role="alert" className="deal-notice" data-deal-stale="">{t("unavailable")}</p>
        : (changed || stale) && <p role="status" className="deal-notice" data-deal-stale="">{t(stale ? "stale" : "changed")}</p>}
      <div className="deal-layout" hidden={unavailable}>
        <div className="deal-stack">
          <section className="deal-sheet deal-stack">
            <div className="deal-row deal-space">
              <h2><FileCheck2 aria-hidden="true" />{t("draft")}</h2>
              <a className="deal-link" href={contractLink(href, { revision: current.revision })} target="_blank" rel="noopener noreferrer">
                {t("version", { number: current.revision })}<ArrowUpRight aria-hidden="true" />
              </a>
            </div>
            <details className="deal-details">
              <summary>{t("clauses", { count: current.clauses.length })}</summary>
              <ol className="deal-scroll">
                {current.clauses.map(item => <li key={item.id}>
                  <h4 dir="auto">{item.clause}. {item.heading}</h4><blockquote dir="auto">{item.text}</blockquote>
                </li>)}
              </ol>
            </details>
          </section>
          <section className="deal-sheet deal-stack" aria-labelledby="deal-list">
            <h2 id="deal-list" tabIndex={-1}><Files aria-hidden="true" />
              {t("selected", { count: sources.length, max: dealSourceLimit })}
            </h2>
            {!sources.length && <p className="deal-caption">{t("empty")}</p>}
            {sources.map((source, i) => <article key={i} data-deal-source={i + 1} id={"deal-source-" + (i + 1)}
              className="deal-item">
              <div className="deal-row deal-space">
                <div className="deal-grow">
                  <p className="deal-caption">{t("reference", { number: i + 1 })} · {t(`kind.${source.input.kind}`)}</p>
                  <h3 dir="auto">{source.label}</h3>
                </div>
                <div className="deal-row">
                  <Button type="button" size="sm" variant="ghost" data-deal-edit="" disabled={busy || privateDraft} onClick={() => {
                    setResult(undefined)
                    setEditing(i)
                    setEditor(editor + 1)
                    focus("deal-editor")
                  }}><Pencil data-icon="inline-start" aria-hidden="true" />{t("edit")}</Button>
                  <Button type="button" size="sm" variant="ghost" data-deal-remove="" disabled={busy || privateDraft} onClick={() => {
                    setSources(sources.filter((_, j) => i !== j))
                    setResult(undefined)
                  }}><Trash2 data-icon="inline-start" aria-hidden="true" />{t("remove")}</Button>
                </div>
              </div>
              <p className="deal-caption">
                {[source.author, source.date, source.input.kind === "record" ? t("version", { number: source.input.revision }) : "",
                  t(`standing.${source.input.standing}`), t(`priority.${source.input.priority}`)].filter(Boolean).join(" · ")}
              </p>
              {outdated(source, base) && <p className="deal-notice">{t("reloadSource")}</p>}
              <details className="deal-details">
                <summary>{t("wording")}</summary>
                <blockquote className="deal-text" dir="auto">{source.wording}</blockquote>
              </details>
            </article>)}
          </section>
          {(editing !== undefined || sources.length < dealSourceLimit) && <div id="deal-editor" tabIndex={-1}>
            <DealSource key={editor} base={base} href={href} version={version}
              original={editing !== undefined ? sources[editing] : undefined} editing={privateDraft} busy={busy}
              change={() => { setDirty(true); setResult(undefined) }} remaining={remaining} submit={save} reset={reset} />
          </div>}
        </div>
        <aside>
          <fieldset className="deal-sheet deal-stack" disabled={busy}>
            <h2><ScanSearch aria-hidden="true" />{t("review")}</h2>
            {!models ? <p className="deal-caption" data-deal-permission="">{t("permission")}</p> : <>
              <label className="deal-field">{generator("model")}
                <select data-deal-model="" value={route} onChange={event => { setRoute(event.target.value); setResult(undefined) }}>
                  {!choice && <option value={route} disabled>{generator("choose")}</option>}
                  {models.models.map(model => <option key={model.id} value={model.id}>{model.provider} · {model.model}</option>)}
                </select>
              </label>
              {choice?.reasoning && <label className="deal-field">{generator("depth")}
                <select data-deal-depth="" value={depth} onChange={event => {
                  setDepth(event.target.value as ReasoningDepth)
                  setResult(undefined)
                }}>
                  {reasoningDepths.map(value => <option key={value} value={value}>{generator(`levels.${value}`)}</option>)}
                </select>
              </label>}
              {privateDraft && <p className="deal-notice">{t("unsaved")}</p>}
              {(pending === "preparing" || pending === "sending") && <p role="status">{semantic(pending)}</p>}
              {result?.status === "preview" ? <div className="deal-stack deal-disclosure" data-deal-request="">
                <h3 id="deal-disclosure" tabIndex={-1}>{t("beforeSending")}</h3>
                <p><strong>{result.provider} · {result.model}</strong><br />{result.origin}</p>
                <p>{generator("terms", { bytes: result.bytes, days: result.retentionDays, cost: (result.maxPence / 100).toFixed(2) })}</p>
                <p>{t("disclosure", { count: sources.length, number: current.revision })}</p>
                <details className="deal-details">
                  <summary>{generator("outbound")}</summary>
                  <pre tabIndex={0}>{result.instructions}</pre>
                  <pre tabIndex={0}>{result.input}</pre>
                </details>
                <Button type="button" data-deal-confirm="" disabled={!ready} onClick={() => void assess(result.approval)}>{semantic("confirm")}</Button>
                <Button type="button" data-deal-cancel="" variant="outline" onClick={() => setResult(undefined)}>{t("cancel")}</Button>
              </div> : <>
                {result?.status === "reviewed" ? <p role="status" className="deal-caption">
                  {client("charged", { model: result.model, cost: (result.pence / 100).toFixed(2) })}
                </p> : result && <p role="alert" data-deal-error={result.status}>
                  {["denied", "invalid", "withheld", "empty", "size"].includes(result.status)
                    ? t(`errors.${result.status}`) : semantic(`errors.${result.status}`)}
                </p>}
                <p className="deal-caption">{t("previewHelp")}</p>
                <Button type="button" data-deal-preview="" disabled={!ready} onClick={() => void assess()}>{generator("preview")}</Button>
              </>}
            </>}
          </fieldset>
        </aside>
      </div>
      {accepted && <DealRecheck accepted={accepted} href={href} report={!unavailable && result?.status === "reviewed" ? result : undefined} />}
      {!unavailable && result?.status === "reviewed" && <DealResults key={current.revision} result={result}
        sources={sources} current={current} href={href}>
        <DealResolution report={result} sources={sources} revision={current.revision} busy={busy} plan={propose} decide={saveDecision} />
      </DealResults>}
    </div>
  </main>
}
