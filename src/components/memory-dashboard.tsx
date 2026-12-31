// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useEffectEvent, useRef, useState } from "react"
import { ArrowRight, BookOpen, CircleAlert, FileCheck2, LockKeyhole, RefreshCw, Search } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { contractTest } from "@/app/workspace/contract-test"
import { checkImpact, recheck, reloadDashboard } from "@/app/workspace/[organisationId]/memory/actions"
import { MemoryImpact, impactTarget, matchCount } from "./memory-impact"
import { ProposalScope } from "./proposal-impact"
import type { ImpactScan, RunImpact } from "@/lib/memory-impact"
import type { DashboardData, ProfileFact, RunBatch } from "@/lib/memory-dashboard"
import { FactCard, type ChangeMemory } from "./memory-facts"
import { linkedTo, MemoryRechecks } from "./memory-rechecks"
import "./memory-dashboard.css"

const tabs = { facts: BookOpen, conflicts: CircleAlert, checks: FileCheck2 }
type Tab = keyof typeof tabs

export function MemoryDashboard({ initial, organisationId, editorId }: {
  initial: DashboardData; organisationId: string; editorId: string
}) {
  const t = useTranslations("memoryDashboard")
  const ct = useTranslations("contractTests")
  const [data, setData] = useState<DashboardData | null>(initial)
  const [tab, setTab] = useState<Tab>("facts")
  const [profile, setProfile] = useState("")
  const [query, search] = useState("")
  const [linked, link] = useState<string>()
  const [initiallyAffected, prioritise] = useState(false)
  const [error, fail] = useState("")
  const [busy, setBusy] = useState(false)
  const [concealed, hide] = useState(false)
  const [generation, reset] = useState(0)
  const [scan, setScan] = useState<ImpactScan>()
  const [analysing, showImpact] = useState(false)
  const lock = useRef(false)
  const returned = useRef(false)

  function begin() {
    if (lock.current) return false
    lock.current = true
    fail("")
    setBusy(true)
    return true
  }

  async function finish(refresh: boolean, keepResults = false) {
    try {
      while (refresh || returned.current) {
        const external = returned.current
        refresh = returned.current = false
        const next = await reloadDashboard(organisationId, editorId).catch(() => null)
        setData(next)
        if (!next || (!keepResults && !external) || (external && JSON.stringify(next) !== JSON.stringify(data))) {
          reset(n => n + 1)
          setScan(undefined)
          showImpact(false)
        }
        if (!next || !next.facts.some(f => f.id === linked)) link(undefined)
        if (profile && profile !== "company" && !next?.clients.some(c => c.id === profile)) setProfile("")
      }
    } finally {
      lock.current = false
      hide(false)
      setBusy(false)
    }
  }

  function reload() {
    if (begin()) void finish(true)
  }

  const regain = useEffectEvent(() => {
    if (document.hidden) return
    hide(true)
    returned.current = true
    reload()
  })
  useEffect(() => {
    const visible = () => document.hidden ? hide(true) : regain()
    window.addEventListener("focus", visible)
    document.addEventListener("visibilitychange", visible)
    return () => {
      window.removeEventListener("focus", visible)
      document.removeEventListener("visibilitychange", visible)
    }
  }, [])

  const change: ChangeMemory = async (item, operation) => {
    if (!begin()) return false
    const result = await contractTest(organisationId, item.projectId, item.contractId, editorId, operation).catch(() => null)
    const ok = result?.status === "memory" || result?.status === "saved"
    if (!ok) fail(operation.action === "save" ? ct("error." + (result?.status ?? "unavailable")) :
      ct("memory." + (result?.status ?? "unavailable")))
    if (result?.status === "memory" && operation.action === "remember" && operation.ref) {
      const updated = result.facts.find(row => row.id === operation.ref?.id)
      if (updated) {
        await discover({ projectId: item.projectId, contractId: item.contractId, ...updated }, false)
        return ok
      }
    }
    await finish(true)
    return ok
  }

  async function discover(fact: Omit<ProfileFact, "history">, open: boolean) {
    if (open && !begin()) return
    const result = await checkImpact(organisationId, editorId, { action: "scan", target: impactTarget(fact) }).catch(() => null)
    setScan(result?.status === "scanned" ? result : undefined)
    showImpact(open && result?.status === "scanned")
    if (result?.status !== "scanned") fail(t("impact.scanFailed"))
    await finish(!open || result?.status !== "scanned", true)
  }

  const runImpact: RunImpact = async operation => {
    if (!begin()) return { status: "duplicate" }
    const result = await checkImpact(organisationId, editorId, operation).catch(() => ({
      status: operation.action === "analyse" && operation.approval ? "uncertain" as const : "unavailable" as const,
    }))
    await finish(result.status === "saved", true)
    return result
  }

  const batch: RunBatch = async request => {
    if (!begin()) return { status: "blocked", reason: "duplicate" }
    const result = await recheck(organisationId, editorId, request).catch(() => ({
      status: "blocked" as const, reason: request.approval && request.mode === "ai" ? "uncertain" as const : "unavailable" as const,
    }))
    await finish(result.status !== "quoted", true)
    return result
  }

  function navigate(target: Tab, fact?: ProfileFact) {
    setTab(target)
    setScan(undefined)
    showImpact(false)
    prioritise(false)
    link(fact?.id)
    search("")
    setProfile("")
    fail("")
  }

  if (!data) return <div className="md-panel md-stack" role="alert">
    {t("unavailable")}<Button onClick={reload} disabled={busy}>{ct("memory.reload")}</Button>
  </div>

  const { facts, conflicts, clients, agreements } = data
  const names = new Map(clients.map(({ id, name }) => [id, clients.some(other => other.id !== id && other.name === name)
    ? name + " · " + id.slice(0, 8) : name]))
  const nameOf = (fact: ProfileFact) => fact.clientId ? names.get(fact.clientId) ?? ct("client") : ct("company")
  const needle = query.trim().toLowerCase()
  const matches = (fact: ProfileFact) => (!profile || (fact.clientId ?? "company") === profile) &&
    [fact.text, fact.source, nameOf(fact)].some(text => text.toLowerCase().includes(needle))
  const byId = new Map(facts.map(fact => [fact.id, fact]))
  const visible = facts.filter(matches)
  const pairs = conflicts.filter(({ left, right }) => matches(byId.get(left)!) || matches(byId.get(right)!))
  const attention = agreements.filter(row => row.tests.some(test => test.impact.reasons.length))
  const counts = { facts: facts.length, conflicts: conflicts.length, checks: agreements.length }
  const scanned = scan && byId.get(scan.current.id)
  function card(fact: ProfileFact) {
    const linked = agreements.filter(row => row.tests.some(test => linkedTo(row, fact, test))).length
    return <FactCard key={fact.id + fact.version} fact={fact} name={nameOf(fact)} change={change}
      linked={linked} openTests={() => navigate("checks", fact)} impact={() => void discover(fact, true)} />
  }

  return <section className="memory-dashboard md-stack" aria-busy={busy}>
    <header className="md-row md-between">
      <div><h1>{t("title")}</h1>
        <p className="md-meta"><LockKeyhole size={14} aria-hidden="true" />{t("private")}</p></div>
      <Button type="button" disabled={busy} variant="outline" onClick={reload}>
        <RefreshCw data-icon="inline-start" aria-hidden="true" />{t("refresh")}
      </Button>
    </header>
    {error && <p role="alert" className="md-warning">{error}</p>}
    <div className="md-stack" inert={busy || concealed} style={concealed ? { visibility: "hidden" } : undefined}>
      {analysing && scan && scanned && scanned.version === scan.current.version ?
        <ProposalScope value={{ organisationId, actorId: editorId }}>
          <MemoryImpact scan={scan} fact={scanned} name={nameOf(scanned)} run={runImpact}
            close={() => { showImpact(false); setScan(undefined) }} />
        </ProposalScope> : <>
      <nav className="md-tabs" aria-label={t("title")}>
        {(Object.keys(tabs) as Tab[]).map(key => {
          const Icon = tabs[key]
          return <button key={key} type="button" data-md-tab={key} aria-pressed={tab === key}
            onClick={() => navigate(key)}><Icon size={18} aria-hidden="true" />{t(key)}<span>{counts[key]}</span></button>
        })}
      </nav>
      {scan && scanned?.version === scan.current.version && <div className="md-panel md-entry" data-mi-notice="">
        <div className="md-row md-between">
          <div><strong>{t("impact.updated")}</strong><p className="md-meta">{t("impact.found", matchCount(scan))}</p></div>
          <Button type="button" data-mi-show="" onClick={() => showImpact(true)}>
            {t("impact.title")}<ArrowRight data-icon="inline-end" aria-hidden="true" />
          </Button>
        </div>
      </div>}
      <div className="md-tools">
        <label className="md-search"><Search size={17} aria-hidden="true" />
          <input type="search" data-md-search="" value={query} onChange={e => search(e.target.value)}
            aria-label={t(tab === "checks" ? "findTest" : "search")} placeholder={t(tab === "checks" ? "findTest" : "search")} />
        </label>
        {tab !== "checks" && <select aria-label={ct("memory.profile")} value={profile} onChange={e => setProfile(e.target.value)}>
          <option value="">{t("everyone")}</option>
          <option value="company">{ct("company")}</option>
          {clients.map(({ id }) => <option key={id} value={id}>{names.get(id)}</option>)}
        </select>}
      </div>
      {tab === "checks" ? <MemoryRechecks key={generation} {...{ data, organisationId, change, batch }}
        query={needle} initiallyAffected={initiallyAffected} linked={linked ? byId.get(linked) : undefined} reset={() => navigate("checks")} /> :
        <div className="md-layout">
          {tab === "facts" ? <div className="md-panel">
            {visible.length ? visible.map(card) : <p className="md-entry">{facts.length ? ct("memory.noMatches") : t("empty")}</p>}
          </div> : <div className="md-stack" key="pairs">
            {!pairs.length && <p className="md-panel">{t("noConflicts")}</p>}
            {pairs.map(({ left, right, reason }) => <section className="md-panel" data-md-conflict={reason} key={left + right}>
              <h2 className="md-row md-agreement"><CircleAlert size={17} aria-hidden="true" />{t(reason)}</h2>
              {card(byId.get(left)!)}{card(byId.get(right)!)}
            </section>)}
          </div>}
          <aside className="md-panel md-side md-stack">
            <h2>{t("attention")}</h2>
            {tab === "facts" && <button className="md-action" type="button" onClick={() => navigate("conflicts")}>
              <span>{t("reviewPairs", { count: conflicts.length })}</span><ArrowRight aria-hidden="true" size={16} />
            </button>}
            <button className="md-action" type="button" onClick={() => { navigate("checks"); prioritise(attention.length > 0) }}>
              <span>{t("reviewTests", { count: attention.length })}</span><ArrowRight aria-hidden="true" size={16} />
            </button>
            <p className="md-meta">{t(tab === "facts" ? "hint" : "conflictHint")}</p>
          </aside>
        </div>}
      </>}
    </div>
  </section>
}
