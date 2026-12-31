// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useId, useMemo, useRef } from "react"
import { ArrowLeft, ArrowRight, ChevronDown, Crosshair, FilePenLine, RotateCcw, ShieldAlert, Sparkles, TriangleAlert } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { diffClauseWording } from "@/lib/clause-wording-diff"
import type { NodeKey } from "@/lib/project-link-map"
import { trialLimit, type TrialKind, type TrialRole } from "@/lib/wording-trial"
import type { ActiveTrial } from "./use-wording-trial"
import "./wording-trial.css"

type Locate = (key: NodeKey) => void
type Panels = { trial: ActiveTrial; locate: Locate; selected?: NodeKey }
const money = (pence: number) => "£" + (pence / 100).toFixed(2)
const icons = { root: FilePenLine, loss: ShieldAlert, conflict: TriangleAlert, followUp: ArrowRight }

export function TrialTag({ kind }: { kind: TrialKind | "root" }) {
  const t = useTranslations("wordingTrial")
  const Icon = icons[kind]
  return <span className="wt-tag" data-kind={kind}><Icon size={13} aria-hidden="true" />{t(kind)}</span>
}

function Comparison({ original, wording }: Pick<ActiveTrial, "original" | "wording">) {
  const t = useTranslations("wordingTrial")
  const changes = useMemo(() => diffClauseWording(original, wording), [original, wording])
  return <details className="wt-diff" open={original.length + wording.length < 600}>
    <summary><ChevronDown size={14} aria-hidden="true" />{t(changes ? "changes" : "original")}</summary>
    <p dir="auto">{changes?.map((part, index) => part.added ? <ins key={index}>{part.value}</ins>
      : part.removed ? <del key={index}>{part.value}</del> : part.value) ?? original}</p>
  </details>
}

function Target({ trial, id, kind, locate }: Panels & { id: NodeKey; kind: TrialKind }) {
  const t = useTranslations("wordingTrial")
  const entry = trial.all.get(id)
  if (!entry) return null
  const { clause, contract } = entry
  const via = trial.paths.get(id)?.via
  return <>
    <div className="wt-row">
      <TrialTag kind={kind} />
      <Button type="button" variant="ghost" size="icon-xs" data-trial-locate=""
        title={t("locate", { title: clause.title })} aria-label={t("locate", { title: clause.title })} onClick={() => locate(id)}>
        <Crosshair aria-hidden="true" />
      </Button>
    </div>
    {contract.id !== trial.entry.contract.id && <small>{contract.title}</small>}
    <h5>§ {clause.number} <bdi>{clause.title}</bdi></h5>
    {!!via?.length && <small>{t("via", { path: via.map(key => trial.all.get(key)!.clause.title).join(" → ") })}</small>}
  </>
}

function Assessment({ trial, locate, selected }: Panels) {
  const t = useTranslations("wordingTrial")
  const s = useTranslations("proposalImpact.semantic")
  const m = useTranslations("memoryDashboard")
  const model = useTranslations("modelChat")
  const { result, pending, dirty, blocker } = trial
  if (blocker) return <p className="link-warning" role="status" data-trial-blocker="">
    {t("broken", { document: blocker.contract.title, number: blocker.clause.number, title: blocker.clause.title })}
  </p>
  if (dirty) return <p className="wt-note">{t("dirty")}</p>
  return <div className="wt-ai" data-trial-ai={pending ?? result?.status ?? "idle"}>
    {pending ? <p role="status">{s(pending)}</p> : !result ? <>
      <Button type="button" size="sm" variant="outline" data-trial-quote="" onClick={() => trial.review()}>
        <Sparkles aria-hidden="true" data-icon="inline-start" />{t("quote")}
      </Button>
      <small>{t("noSend")}</small>
    </> : result.status === "preview" ? <>
      <div className="wt-row"><strong>{s("maximum")}</strong><strong>{money(result.maxPence)}</strong></div>
      <p>{t("scope", { documents: result.documents, clauses: result.clauses })}</p>
      <p><bdi>{result.provider} · {result.model}</bdi> · {model(result.depth)}</p>
      <small><bdi>{result.origin}</bdi> · {m("retention", { days: result.retentionDays, bytes: result.bytes })}</small>
      <details><summary><ChevronDown size={14} aria-hidden="true" />{m("payload")}</summary>
        <pre tabIndex={0} data-trial-payload="">{result.instructions}{"\n\n"}{result.input}</pre>
      </details>
      <div className="wt-actions">
        <Button type="button" size="sm" data-trial-send="" onClick={() => trial.review(result.approval)}>
          {s("send", { cost: money(result.maxPence) })}</Button>
        <Button type="button" size="sm" variant="ghost" onClick={trial.clear}>{s("cancel")}</Button>
      </div>
    </> : result.status === "analysed" ? <>
      <h4><Sparkles aria-hidden="true" size={16} />{t("assessment")} · {result.findings.length}</h4>
      <small role="status">{result.model} · {s("charged", { cost: money(result.pence) })}</small>
      {result.findings.length === 0 && <p>{t("empty")}</p>}
      {result.findings.map(f => <article key={f.key} data-trial-key={f.key} data-trial-kind={f.kind}
        data-active={selected === f.key}>
        <Target trial={trial} locate={locate} id={f.key} kind={f.kind} />
        <p dir="auto">{f.reason}</p>
        <small>{t("alternative")}</small>
        <blockquote dir="auto">{f.alternative}</blockquote>
        <small>{t("original")}</small>
        <blockquote dir="auto">{f.quote}</blockquote>
        <small>{t("suggestion")}</small>
        <blockquote dir="auto" data-trial-suggestion="">{f.suggestion}</blockquote>
      </article>)}
    </> : <>
      <p role="alert">{["denied", "invalid", "stale"].includes(result.status) ? t("status." + result.status) :
        s("error." + result.status)}</p>
      {result.pence !== undefined && <small>{s("charged", { cost: money(result.pence) })}</small>}
      <Button type="button" variant="outline" size="sm" data-trial-quote="" onClick={() => trial.review()}>{s("retry")}</Button>
    </>}
  </div>
}

export function WordingTrial({ trial, selected, close, locate }: Panels & { close: () => void }) {
  const t = useTranslations("wordingTrial")
  const id = useId()
  const panel = useRef<HTMLElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const { contract, clause } = trial.entry
  const locked = trial.pending === "running"
  const invalidLength = trial.wording.length > trialLimit || trial.original.length > trialLimit
  useEffect(() => { input.current?.focus({ preventScroll: true }) }, [])
  useEffect(() => {
    if (selected === trial.root || !selected) return
    const card = panel.current?.querySelector<HTMLElement>(`[data-trial-key="${CSS.escape(selected)}"]`)
    card?.scrollIntoView({ block: "nearest" })
  }, [trial.root, selected])
  return <aside className="wt-panel" ref={panel} data-trial-panel="" aria-labelledby={id}>
    <div className="wt-heading">
      <Button type="button" size="icon-sm" variant="ghost" data-trial-close="" aria-label={t("close")} title={t("close")} onClick={close}>
        <ArrowLeft aria-hidden="true" />
      </Button>
      <div><small>{contract.title}</small><h3 id={id}>§ {clause.number} <bdi>{clause.title}</bdi></h3></div>
    </div>
    <div className="wt-compose">
      <label className="wt-row">{t("role")}
        <select data-trial-role="" value={trial.role} disabled={locked}
          onChange={event => trial.update({ role: event.target.value as TrialRole })}>
          <option value="supplier">{t("supplier")}</option><option value="customer">{t("customer")}</option>
        </select>
      </label>
      <div className="wt-row">
        <label htmlFor={id + "-text"}>{t("alternative")}</label>
        <Button type="button" variant="ghost" size="xs" disabled={locked || trial.wording === trial.original} onClick={() => {
          trial.reset()
          input.current?.focus()
        }}><RotateCcw data-icon="inline-start" aria-hidden="true" />{t("reset")}</Button>
      </div>
      <textarea ref={input} id={id + "-text"} rows={3} data-trial-input="" autoComplete="off" spellCheck={false} dir="auto"
        readOnly={locked} aria-invalid={invalidLength || undefined} value={trial.wording}
        onChange={event => trial.update({ wording: event.target.value })} />
      {invalidLength ? <p role="status">{t("tooLong", { limit: trialLimit })}</p> :
        trial.valid ? <Comparison original={trial.original} wording={trial.wording.trim()} /> :
          <p className="wt-note">{t("hint", { count: trial.paths.size })}</p>}
    </div>
    {trial.valid && !invalidLength && <>
      <Assessment trial={trial} locate={locate} selected={selected} />
      <div data-trial-local="" className="wt-local">
        <h4 aria-live="polite">{t("localTitle")} · {trial.local.length}</h4>
        <small>{trial.local.length ? t("scopeLocal") : t("noLocal")}</small>
        {trial.local.map(f => <article key={f.key + f.message} data-trial-key={f.key} data-trial-kind={f.kind}
          data-active={selected === f.key && selected !== trial.root}>
          <Target trial={trial} locate={locate} id={f.key} kind={f.kind} />
          <p>{t("local." + f.message, f.args)}</p>
          {f.key !== trial.root && <details open={selected === f.key}>
            <summary><ChevronDown size={14} aria-hidden="true" />{t("original")}</summary>
            <blockquote dir="auto">{trial.all.get(f.key)?.clause.text}</blockquote>
          </details>}
        </article>)}
      </div>
    </>}
  </aside>
}
