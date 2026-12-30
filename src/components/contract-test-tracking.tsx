// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useCallback, useEffect, useState, type ReactNode } from "react"
import { Check, CircleAlert, Clock3, History, Sparkles, Trash2 } from "lucide-react"
import { useLocale, useTranslations } from "next-intl"
import type { HistoryRun, RunContractTest, TestComparison, TestImpact, TestRef } from "@/lib/contract-tests"
import { counterparty } from "@/lib/contract-tests"
import { Button } from "@/components/ui/button"
import "./contract-test-tracking.css"

export type Monitor = {
  visible: boolean
  memoryRevision?: number
  onNotice: (notice?: { count: number; label: string }) => void
}

export function useTestImpact({ visible, onNotice, manage, revision, unsaved, open, memoryRevision }: Monitor & {
  manage: RunContractTest; revision: number; unsaved: boolean; open: boolean
}) {
  const t = useTranslations("contractTests.tracking")
  const [items, setItems] = useState<TestImpact[]>()
  const [failed, setFailed] = useState(false)
  const [epoch, trigger] = useState(0)
  const [focus, returned] = useState(0)
  const refresh = useCallback((reset = false) => {
    if (reset) { setItems(undefined); setFailed(false) }
    trigger(n => n + 1)
  }, [])
  useEffect(() => {
    const recheck = () => { returned(n => n + 1); refresh() }
    window.addEventListener("focus", recheck)
    return () => window.removeEventListener("focus", recheck)
  }, [refresh])

  useEffect(() => {
    if (unsaved) return
    let active = true
    const timer = setTimeout(async () => {
      const response = await manage({ action: "impact", revision }).catch(() => null)
      if (!active) return
      setFailed(response?.status !== "impact")
      setItems(response?.status === "impact" ? response.tests : undefined)
    }, open ? 80 : visible ? 350 : 1100)
    return () => { active = false; clearTimeout(timer) }
  }, [manage, revision, unsaved, epoch, open, visible, memoryRevision])

  const count = items?.filter(entry => entry.reasons.length).length ?? 0
  const label = count ? t("affected", { count }) : undefined
  useEffect(() => {
    onNotice(label ? { count, label } : undefined)
    return () => onNotice(undefined)
  }, [count, label, onNotice])
  return { items, failed, label, refresh, focus }
}

export function ImpactLabel({ impact, compact }: { impact?: TestImpact; compact?: boolean }) {
  const t = useTranslations("contractTests.tracking")
  const locale = useLocale()
  if (!impact) return null
  const { checked, reasons } = impact
  if (compact) return <span className="ct-indicator" data-test-impact={reasons.join(" ") || (checked ? "current" : "new")}>
    {reasons.length ? <CircleAlert aria-hidden="true" /> : checked ? <Check aria-hidden="true" /> : <Clock3 aria-hidden="true" />}
    {reasons.length ? t("repeat") : checked ? t("current") : t("new")}
  </span>
  if (!reasons.length) return null
  return <section className="ct-caution ct-impact" data-impact-reasons={reasons.join(" ")}>
    <h4><CircleAlert aria-hidden="true" />{t("repeat")}</h4>
    {reasons.map(reason => <p key={reason}>{t(reason)}</p>)}
    {checked && <p>{t("last", { date: new Date(checked.date).toLocaleString(locale), revision: checked.revision })}</p>}
  </section>
}

type Viewers = {
  comparison: (snapshot: TestComparison) => ReactNode
  evaluation: (run: HistoryRun) => ReactNode
}

export function TestHistory({ manage, test, comparison, evaluation, cleared }: Viewers & {
  manage: RunContractTest; test: TestRef; cleared: () => void
}) {
  const t = useTranslations("contractTests")
  const locale = useLocale()
  const [runs, setRuns] = useState<HistoryRun[]>()
  const [failed, fail] = useState(false)
  const [busy, wait] = useState(false)
  const [confirming, confirm] = useState(false)
  const [snapshot, show] = useState<{ id: string; data: TestComparison }>()
  const { id, version } = test
  useEffect(() => {
    let active = true
    void manage({ action: "history", test: { id, version } }).then(response => {
      if (!active) return
      if (response.status === "history") setRuns(response.runs)
      else fail(true)
    }).catch(() => { if (active) fail(true) })
    return () => { active = false }
  }, [manage, id, version])

  async function request(runId?: string) {
    wait(true)
    fail(false)
    confirm(false)
    show(undefined)
    try {
      const response = await manage(runId ? { action: "replay", test, id: runId } : { action: "clearHistory", test })
      if (response.status === "replayed" && runId) {
        show({ id: runId, data: response.snapshot })
      } else if (response.status === "history") {
        setRuns(response.runs)
        cleared()
      } else {
        setRuns(undefined)
        fail(true)
      }
    } catch { fail(true); setRuns(undefined) }
    finally { wait(false) }
  }

  return <section className="ct-history" data-test-history="">
    <div className="ct-row">
      <h4><History aria-hidden="true" />{t("tracking.history")}</h4>
      {!confirming && <Button type="button" variant="ghost" size="sm" data-history-clear="" disabled={busy || !runs}
        onClick={() => confirm(true)}><Trash2 data-icon="inline-start" aria-hidden="true" />{t("tracking.clear")}</Button>}
    </div>
    <p className="ct-hint">{t("tracking.retention")}</p>
    {confirming && <div className="ct-caution ct-row">
      <p>{t("tracking.confirm")}</p>
      <Button type="button" variant="outline" onClick={() => confirm(false)}>{t("cancel")}</Button>
      <Button type="button" variant="destructive" data-history-confirm="" onClick={() => void request()}>{t("tracking.clear")}</Button>
    </div>}
    {failed ? <p role="alert">{t("tracking.error")}</p> : !runs ? <p role="status">{t("tracking.loading")}</p> :
      !runs.length ? <p className="ct-hint" data-history-empty="">{t("tracking.empty")}</p> :
        runs.map((run, index) => <details key={run.id} data-history-run="" open={index === 0}>
          <summary>
            {run.evaluation ? <Sparkles aria-hidden="true" /> : <Check aria-hidden="true" />}
            {run.evaluation ? run.evaluation.model : t("tracking.local")}
            <time dateTime={run.date}>{new Date(run.date).toLocaleString(locale)}</time>
            <span>{t("tracking.versions", { version: run.version, from: run.definition.baseline, to: run.revision })}</span>
          </summary>
          <div className="ct-archive">
            <strong dir="auto">{run.definition.title}</strong>
            <p dir="auto">{run.definition.expectation}</p>
            <ul className="ct-facts">{run.definition.facts.map((fact, i) => <li key={i}>
              <span>{t(fact.party === "company" ? "company" : counterparty(run.definition.role))} · {t(fact.kind)}
                {fact.memory && " · " + t("memory.link", { version: fact.memory.version })}</span>
              <bdi>{fact.text}</bdi>
              {fact.source && <p className="ct-hint">{t("sourceLabel")} · <bdi>{fact.source}</bdi></p>}
            </li>)}</ul>
            {run.evaluation ? evaluation(run) : <p className="ct-hint">{t("tracking.localNote")}</p>}
            {snapshot?.id === run.id ? comparison(snapshot.data) :
              <Button type="button" variant="outline" size="sm" disabled={busy} data-history-replay=""
                onClick={() => void request(run.id)}>{t("tracking.replay")}</Button>}
          </div>
        </details>)}
  </section>
}
