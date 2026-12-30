// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useState } from "react"
import { ArrowUpRight, CheckCircle2, CircleAlert, FileText, ListChecks, Sparkles } from "lucide-react"
import { useFormatter, useLocale, useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { FactText, type ChangeMemory } from "./memory-facts"
import type { SavedTest } from "@/lib/contract-tests"
import type {
  BatchItem, BatchRequest, BatchResponse, DashboardAgreement, DashboardData, DashboardTest, ProfileFact, RunBatch,
} from "@/lib/memory-dashboard"

const ref = ({ id, version }: SavedTest) => ({ id, version })
const ready = ({ impact }: DashboardTest) => !!impact.stamp && !impact.reasons.includes("memory")
const money = (pence: number) => "£" + (pence / 100).toFixed(2)

export function linkedTo(agreement: DashboardAgreement, fact: ProfileFact, { test }: DashboardTest) {
  return (!fact.clientId || agreement.clientIds.includes(fact.clientId)) &&
    test.definition.facts.some(item => item.memory?.id === fact.id)
}

function ChangedInputs({ data, agreement, test, change }: {
  data: DashboardData; agreement: DashboardAgreement; test: SavedTest; change: ChangeMemory
}) {
  const t = useTranslations("memoryDashboard")
  const ct = useTranslations("contractTests")
  const { facts } = test.definition
  const updates = facts.map(input => data.facts.find(fact => fact.id === input.memory?.id &&
    (!fact.clientId || agreement.clientIds.includes(fact.clientId))))
  const missing = facts.some((input, i) => input.memory && !updates[i])
  const next = facts.map((input, i) => {
    const entry = updates[i]
    if (!entry || input.memory?.version === entry.version) return input
    const { id, version, text, source, kind } = entry
    return { party: input.party, text, source, kind, memory: { id, version } }
  })
  return <div className="md-warning">
    {missing ? <p>{ct("memory.missing")}</p> : <>
      {facts.map((input, i) => next[i] !== input && <div className="md-diff" key={i}>
        <div><strong>{t("savedInput", { version: input.memory!.version })}</strong><FactText fact={input} /></div>
        <div><strong>{ct("memory.link", { version: next[i].memory!.version })}</strong><FactText fact={next[i]} /></div>
      </div>)}
      <p>{t("keepBaseline")}</p>
      <Button data-md-adopt="" type="button" variant="outline" onClick={() => void change(agreement, {
        action: "save", revision: agreement.revision, test: ref(test), definition: { ...test.definition, facts: next },
      })}>{t("adopt")}</Button>
    </>}
  </div>
}

type Selection = { item: BatchItem; title: string; label: string }
type Response = { selection: Selection[]; request: BatchRequest; result: BatchResponse }

function Receipt({ response, confirm, clear }: {
  response: Response; confirm: () => void; clear: () => void
}) {
  const { selection, result, request } = response
  const t = useTranslations("memoryDashboard")
  const ct = useTranslations("contractTests")
  const format = useFormatter()
  if (result.status === "blocked") return <div className="md-warning" role="alert">
    {result.index !== undefined && <strong dir="auto">{selection[result.index]?.label}</strong>}
    <p>{ct("error." + result.reason)}</p>
    <Button type="button" variant="outline" onClick={clear}>{t("back")}</Button>
  </div>
  const quoted = result.status === "quoted"
  const ai = request.mode === "ai"
  const priced = !quoted && result.outcomes.some(row => row.pence !== undefined)
  return <section className="md-stack" aria-live="polite">
    <h3>{quoted ? t("estimate") : t("results")}</h3>
    {quoted && <div className="md-row md-between"><strong>{t("maximum")}</strong><b data-md-total="">{money(result.maxPence)}</b></div>}
    {selection.map(({ item, label, title }, index) => {
      const quote = quoted ? result.quotes[index] : undefined
      const details = quote?.details
      const outcome = !quoted ? result.outcomes[index] : undefined
      return <div className="md-receipt" key={item.test.id}>
        <div className="md-row md-between"><strong dir="auto">{title}</strong>
          {quote && <b>{money(quote.maxPence)}</b>}
        </div>
        <p dir="auto">{label}</p>
        <p className="md-meta">{t("versions", { revision: item.revision, version: item.test.version })}</p>
        {quote && <details>
          <summary>{t("chain")}</summary>
          {quote.revisions.map((row, i) => <a key={i} href={row.href} target="_blank" rel="noopener noreferrer">
            {t(row.side)} · <bdi>{row.contract}</bdi> · r{row.revision}
          </a>)}
        </details>}
        {details && <>
          <div className="md-meta">{details.provider} · {details.model} · {details.depth}</div>
          <p className="md-meta">{details.origin} · {t("retention", { days: details.retentionDays, bytes: details.bytes })}</p>
          <details><summary>{t("payload")}</summary>
            <pre tabIndex={0}>{details.instructions}{"\n\n"}{details.input}</pre>
          </details>
        </>}
        {outcome && <div data-md-outcome={outcome.status}>
          <p className="md-row">
            {outcome.status === "recorded" || outcome.status === "reviewed" ?
              <><CheckCircle2 size={15} aria-hidden="true" />{t(outcome.status)}</> :
              outcome.status === "skipped" ? t("skipped") : ct("error." + outcome.status)}
          </p>
          {outcome.summary && <p dir="auto">{outcome.summary}</p>}
          {outcome.changes && <p>{t("changes", outcome.changes)}</p>}
          {ai && outcome.pence !== undefined && <b>{t("charged", { cost: money(outcome.pence) })}</b>}
        </div>}
      </div>
    })}
    {quoted ? <>
      <p className="md-meta">{t("expires", { time: format.dateTime(new Date(result.expires), { timeStyle: "medium" }) })}</p>
      <p>{request.mode === "ai" ? t("confirmAI") : t("localNote")}</p>
      <Button type="button" data-md-run="" onClick={confirm}>{request.mode === "ai" ?
        t("runAI", { cost: money(result.maxPence) }) : t("runLocal")}</Button>
    </> : <>
      {priced && <strong>{t("known", { cost: money(result.outcomes.reduce((sum, row) => sum + (row.pence ?? 0), 0)) })}</strong>}
      {request.mode === "ai" && result.outcomes.some(row => row.pence === undefined && row.status !== "skipped") &&
        <p className="md-warning">{t("unconfirmed")}</p>}
    </>}
    <Button type="button" variant="outline" onClick={clear}>{quoted ? t("cancel") : t("done")}</Button>
  </section>
}

export function MemoryRechecks({ data, organisationId, linked, reset, change, batch, query, initiallyAffected }: {
  data: DashboardData; organisationId: string; linked?: ProfileFact; reset: () => void; change: ChangeMemory
  batch: RunBatch; query: string; initiallyAffected: boolean
}) {
  const t = useTranslations("memoryDashboard")
  const ct = useTranslations("contractTests")
  const format = useFormatter()
  const locale = useLocale() === "ru" ? "ru" : "en-GB"
  const [mode, setMode] = useState<BatchRequest["mode"]>("local")
  const [selected, select] = useState<string[]>([])
  const [response, setResponse] = useState<Response>()
  const [pending, setPending] = useState(false)
  const [affected, setAffected] = useState(initiallyAffected)
  const [limit, setLimit] = useState(false)
  const selection: Selection[] = data.agreements.flatMap(({ projectId, contractId, title, revision, tests }) =>
    tests.filter(row => selected.includes(row.test.id) && ready(row)).map(({ test }) => ({
      item: { projectId, contractId, revision, test: ref(test) }, title, label: test.definition.title,
    })))
  const groups = data.agreements.flatMap(agreement => {
    const match = [agreement.title, agreement.project].some(text => text.toLowerCase().includes(query))
    const tests = agreement.tests.filter(row => (!linked || linkedTo(agreement, linked, row)) &&
      (!affected || row.impact.reasons.length) && (match || row.test.definition.title.toLowerCase().includes(query)))
    return tests.length || (!linked && !affected && match && !agreement.tests.length) ? [{ agreement, tests }] : []
  })

  function toggle(ids: string[], checked: boolean) {
    const next = checked ? [...new Set([...selected, ...ids])] : selected.filter(id => !ids.includes(id))
    setLimit(next.length > 10)
    if (next.length <= 10) {
      setResponse(undefined)
      select(next)
    }
  }
  async function submit(approval?: string) {
    if (pending || !selection.length) return
    const request = { items: selection.map(row => row.item), locale, mode } as BatchRequest
    setPending(true)
    const result = await batch(approval ? { ...request, approval } : request)
    setPending(false)
    setResponse({ request, result, selection })
    if (result.status === "finished") select([])
  }

  return <div className="md-layout">
    <div className="md-stack">
      <div className="md-row md-between">
        <label className="md-check"><input type="checkbox" checked={affected}
          onChange={e => setAffected(e.target.checked)} />{t("affectedOnly")}</label>
        {linked && <button type="button" className="md-link" onClick={reset}>{t("allChecks")}</button>}
      </div>
      {linked && <p className="md-notice" dir="auto">{linked.text}</p>}
      {!groups.length && <p className="md-panel">{t("noAgreements")}</p>}
      {groups.map(({ agreement, tests }) => {
        const { title, project, revision, projectId, contractId } = agreement
        const ids = tests.filter(ready).map(row => row.test.id)
        const count = ids.filter(id => selected.includes(id)).length
        return <article key={contractId} className="md-panel" data-md-agreement={contractId}>
          <div className="md-row md-between md-agreement">
            <label className="md-check">
              <input data-md-all="" type="checkbox" disabled={!ids.length} checked={!!ids.length && count === ids.length}
                ref={el => { if (el) el.indeterminate = count > 0 && count < ids.length }}
                onChange={e => toggle(ids, e.target.checked)} />
              <span><strong dir="auto">{title}</strong><span className="md-meta"><bdi>{project}</bdi> · r{revision}</span></span>
            </label>
            <a className="md-link" href={`/workspace/${organisationId}/projects/${projectId}/contracts/${contractId}#checks`}
              target="_blank" rel="noopener noreferrer">{tests.length ? t("open") : t("create")}
              <ArrowUpRight size={15} aria-hidden="true" /></a>
          </div>
          {!tests.length && <p className="md-entry md-meta">{t("noTests")}</p>}
          {tests.map(row => {
            const { test, impact } = row
            return <div className="md-entry" key={test.id}>
              <label className="md-check">
                <input data-md-test={test.id} type="checkbox" disabled={!ready(row)} checked={selected.includes(test.id)}
                  onChange={e => toggle([test.id], e.target.checked)} />
                <span dir="auto">{test.definition.title}</span>
              </label>
              <div className="md-indent">
                <p className="md-meta">{impact.checked ? ct("tracking.last", {
                  revision: impact.checked.revision, date: format.dateTime(new Date(impact.checked.date), { dateStyle: "medium", timeStyle: "short" }),
                }) + " · " + t(impact.checked.ai ? "ai" : "local") : ct("tracking.new")}</p>
                {impact.reasons.map(reason => <p key={reason} className="md-signal">
                  <CircleAlert size={14} aria-hidden="true" />{ct("tracking." + reason)}</p>)}
                {impact.reasons.includes("memory") && <ChangedInputs {...{ data, agreement, test, change }} />}
              </div>
            </div>
          })}
        </article>
      })}
    </div>
    <aside className="md-panel md-side md-stack">
      <h2 className="md-row"><ListChecks size={19} aria-hidden="true" />{t("selection")}</h2>
      {pending ? <p role="status">{t(response ? "running" : "pricing")}</p> :
        response ? <Receipt response={response} clear={() => setResponse(undefined)}
          confirm={() => { if (response.result.status === "quoted") void submit(response.result.approval) }} /> :
          <>
            <strong>{t("selected", { count: selection.length, agreements: new Set(selection.map(row => row.item.contractId)).size })}</strong>
            <p className="md-meta">{t("selectionHint")}</p>
            {limit && <p role="alert" className="md-warning">{t("limit")}</p>}
            <div className="md-modes">
              {(["local", "ai"] as const).map(option => <button key={option} type="button" data-md-mode={option}
                aria-pressed={mode === option} onClick={() => setMode(option)}>
                {option === "local" ? <FileText size={16} aria-hidden="true" /> : <Sparkles size={16} aria-hidden="true" />}
                {t(option)}
              </button>)}
            </div>
            <p>{t(mode === "ai" ? "aiNote" : "localNote")}</p>
            <Button type="button" data-md-preview="" disabled={!selection.length}
              onClick={() => void submit()}>{t("preview")}</Button>
            {!!selection.length && <Button type="button" variant="ghost" onClick={() => toggle(selected, false)}>{t("clear")}</Button>}
          </>}
    </aside>
  </div>
}
