// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { useTranslations } from "next-intl"
import type { ConfirmedDraft } from "@/lib/draft-save"
import { affectedScenarios, compareScenarios, includedScenarios, initialScenarios } from "@/lib/scenario-regression"
import type { LoadScenarioBasis, ScenarioId, ScenarioReport, ScenarioSettings } from "@/lib/scenarios"
import { ScenarioLibrary } from "./scenario-library"

type Check = { number: number; saved: ConfirmedDraft; report: ScenarioReport; settings: ScenarioSettings }
type Props = {
  semantic?: import("@/lib/semantic-scenario").SemanticAccess
  href: string
  saved: ConfirmedDraft
  unsaved: boolean
  load: LoadScenarioBasis
  onNotice: (notice?: { count: number; label: string }) => void
}

function checkKey(settings: ScenarioSettings) {
  return JSON.stringify([settings.baseline, settings.role, includedScenarios(settings).map(id => [id, settings.answers[id]])])
}

export function ScenarioChecks({ semantic, href, saved, unsaved, load, onNotice }: Props) {
  const t = useTranslations("scenarioLibrary")
  const [settings, setSettings] = useState(() => initialScenarios(saved.revision, saved.briefRole))
  const [error, setError] = useState<"denied" | "unavailable">()
  const [busy, setBusy] = useState(false)
  const [history, setHistory] = useState<Check[]>([])
  const [current, setCurrent] = useState<Check>()
  const number = useRef(0)
  const generation = useRef(0)
  const timer = useRef<number | undefined>(undefined)
  const stale = Boolean(current && current.saved.revision !== saved.revision)
  const affected = useMemo(() => current ? affectedScenarios(current.saved, saved, current.report) : [], [current, saved])

  const warnings = current?.report.findings.filter(item => ["new", "weaker"].includes(item.tentative ?? item.change)) ?? []
  const count = stale ? affected.length : warnings.length
  const notice = stale ? t("affected", { count }) : count ? t("exposures", { count, revision: saved.revision }) : undefined
  useEffect(() => {
    onNotice(notice && count ? { count, label: notice } : undefined)
    return () => onNotice(undefined)
  }, [count, notice, onNotice])

  function invalidate() {
    window.clearTimeout(timer.current)
    generation.current++
  }

  useLayoutEffect(() => {
    setBusy(false)
    setError(undefined)
    return invalidate
  }, [saved.revision, unsaved, href])

  function configure(next: ScenarioSettings) {
    invalidate()
    setBusy(false)
    setError(undefined)
    if (checkKey(next) !== checkKey(settings)) setCurrent(undefined)
    setSettings(next)
  }

  async function check(options: ScenarioSettings) {
    if (unsaved || !includedScenarios(options).length) return
    invalidate()
    const requested = generation.current
    const { baseline } = options
    setBusy(true)
    setError(undefined)
    try {
      const basis = await load(baseline, saved.revision)
      if (requested !== generation.current) return
      if (basis.status !== "ready") {
        setError(basis.status)
        if (basis.status === "denied") {
          setHistory([])
          setCurrent(undefined)
          setSettings({ ...options, automatic: false })
        }
        return
      }
      const report = compareScenarios({ revision: baseline, draft: basis.draft }, saved, options)
      const run = { saved, report, settings: options, number: ++number.current }
      setCurrent(run)
      setHistory(previous => [run, ...previous.slice(0, 9)])
    } catch {
      if (requested === generation.current) setError("unavailable")
    } finally {
      if (requested === generation.current) setBusy(false)
    }
  }

  useEffect(() => {
    if (!settings.automatic || unsaved || busy || error || !includedScenarios(settings).length ||
        (current && !stale)) return
    timer.current = window.setTimeout(() => void check(settings), 750)
    return () => window.clearTimeout(timer.current)
  }, [settings, current, saved.revision, unsaved, busy, error, stale])

  function run(ids?: ScenarioId[]) {
    const next = ids ? { ...settings, selected: ids } : settings
    configure(next)
    void check(next)
  }

  function reopen(value: string) {
    const past = history.find(item => item.number === Number(value))
    if (!past) return
    configure({ ...past.settings, automatic: false })
    setCurrent(past)
  }

  return <ScenarioLibrary semantic={semantic} notice={notice} href={href} revision={saved.revision} unsaved={unsaved} busy={busy} error={error}
    settings={settings} configure={configure} run={run} report={current?.report} affected={affected} stale={stale}
    history={history.length > 0 && <select aria-label={t("history")} value={current?.number ?? ""} disabled={busy}
      onChange={event => reopen(event.target.value)}>
      <option value="" disabled>{t("chooseRun")}</option>
      {history.map(({ number, report }) => <option key={number} value={number}>{t("pastRun", {
        number, baseline: report.baseline, revision: report.revision, count: report.findings.length, role: t(report.role),
      })}</option>)}
    </select>} />
}
