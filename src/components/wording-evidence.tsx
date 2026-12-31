// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useMemo } from "react"
import { ArrowRight, ChevronDown, Crosshair, FilePenLine, ShieldAlert, Sparkles, TriangleAlert } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { diffClauseWording } from "@/lib/clause-wording-diff"
import type { NodeKey } from "@/lib/project-link-map"
import type { TrialFinding, TrialKind, TrialRole } from "@/lib/wording-trial"
import type { ActiveTrial } from "./use-wording-trial"

type Locate = (key: NodeKey) => void
export type Panels = { trial: ActiveTrial; locate: Locate; selected?: NodeKey }
const money = (pence: number) => "£" + (pence / 100).toFixed(2)
const icons = { root: FilePenLine, loss: ShieldAlert, conflict: TriangleAlert, followUp: ArrowRight }

// Localise units in the explanation only. Evidence and edits stay verbatim.
export function useLocalReason() {
  const t = useTranslations("wordingTrial")
  return (key: string, args?: Record<string, string | number>) => {
    if (!args) return t(key)
    const values = Object.entries(args).map(([name, value]) => {
      const period = /^(\d+) (?:(working|business|calendar) )?days?$/u.exec(String(value))
      return [name, period ? t("period." + (period[2] ?? "days"), { count: Number(period[1]) }) : value]
    })
    return t(key, Object.fromEntries(values))
  }
}

export function TrialTag({ kind }: { kind: TrialKind | "root" }) {
  const t = useTranslations("wordingTrial")
  const Icon = icons[kind]
  return <span className="wt-tag" data-kind={kind}><Icon size={13} aria-hidden="true" />{t(kind)}</span>
}

export function WordingDiff({ original, wording }: Pick<ActiveTrial, "original" | "wording">) {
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

export function Assessment({ trial, locate, selected }: Panels) {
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
        <Sparkles aria-hidden="true" data-icon="inline-start" />{t(trial.comparing ? "options.quote" : "quote")}
      </Button>
      <small>{trial.comparing ? t("options.noSend", { count: trial.options.length }) : t("noSend")}</small>
    </> : result.status === "preview" ? <>
      <div className="wt-row"><strong>{s("maximum")}</strong><strong>{money(result.maxPence)}</strong></div>
      {trial.comparing && <p>{t("options.request", { count: trial.options.length })}</p>}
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
      <h4><Sparkles aria-hidden="true" size={16} />{t("assessment")} · {"options" in result
        ? t("options.count", { count: result.options.length }) : result.findings.length}</h4>
      <small role="status">{result.model} · {s("charged", { cost: money(result.pence) })}</small>
      {"findings" in result && <Findings trial={trial} selected={selected} locate={locate} findings={result.findings} />}
    </> : <>
      <p role="alert">{["denied", "invalid", "stale"].includes(result.status) ? t("status." + result.status) :
        s("error." + result.status)}</p>
      {result.pence !== undefined && <small>{s("charged", { cost: money(result.pence) })}</small>}
      <Button type="button" variant="outline" size="sm" data-trial-quote="" onClick={() => trial.review()}>{s("retry")}</Button>
    </>}
  </div>
}

export function Findings({ trial, findings, selected, locate }: Panels & { findings: TrialFinding[] }) {
  const t = useTranslations("wordingTrial")
  return <>
      {findings.length === 0 && <p>{t("empty")}</p>}
      {findings.map(f => <article key={f.key} data-trial-key={f.key} data-trial-kind={f.kind}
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
  </>
}

export function LocalFindings({ trial, local, selected, locate }: Panels & { local: ActiveTrial["local"] }) {
  const t = useTranslations("wordingTrial")
  const reason = useLocalReason()
  return <>
        {local.map(f => <article key={f.key + f.message} data-trial-key={f.key} data-trial-kind={f.kind}
          data-active={selected === f.key && selected !== trial.root}>
          <Target trial={trial} locate={locate} id={f.key} kind={f.kind} />
          <p>{reason("local." + f.message, f.args)}</p>
          {f.key !== trial.root && <details open={selected === f.key}>
            <summary><ChevronDown size={14} aria-hidden="true" />{t("original")}</summary>
            <blockquote dir="auto">{trial.all.get(f.key)?.clause.text}</blockquote>
          </details>}
        </article>)}
  </>
}

export function Role({ trial }: Pick<Panels, "trial">) {
  const t = useTranslations("wordingTrial")
  return <label className="wt-row wt-role">{t("role")}
    <select data-trial-role="" value={trial.role} disabled={trial.pending === "running"}
      onChange={event => trial.roleChange(event.target.value as TrialRole)}>
      <option value="supplier">{t("supplier")}</option><option value="customer">{t("customer")}</option>
    </select>
  </label>
}
