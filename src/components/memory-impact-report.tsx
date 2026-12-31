// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useRef, useState } from "react"
import { ArrowUpRight, Check, LockKeyhole } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { ProposalImpact } from "./proposal-impact"
import type { ImpactPassage, ImpactResult } from "@/lib/memory-impact"

type Props = {
  report: Extract<ImpactResult, { status: "analysed" }>
  accept: () => Promise<void>
  close: () => void
}

function PassageLink({ row }: { row: ImpactPassage }) {
  return <a className="md-link" href={row.href} target="_blank" rel="noopener noreferrer">
    <bdi>{row.contract} · r{row.revision} · {row.number} · {row.title}</bdi>
    <ArrowUpRight size={15} aria-hidden="true" />
  </a>
}

export function ImpactReportView({ report, accept, close }: Props) {
  const t = useTranslations("memoryDashboard.impact")
  const [ack, acknowledge] = useState(false)
  const overview = useRef<HTMLDivElement>(null)
  const byKey = new Map(report.passages.map(row => [row.key, row]))
  const documents = new Map(report.edits.map(edit => {
    const row = byKey.get(edit.key)!
    return [row.contractId, row] as const
  }))
  return <div className="md-layout">
    <div className="md-stack">
      <section className="md-panel md-entry">
        <h2>{t("assessment")}</h2>
        <p dir="auto">{report.summary}</p>
        {report.conditional && <p className="md-warning">{t("conditional")}</p>}
        {!report.risks.length && <p className="md-meta">{t("noRisk")}</p>}
      </section>
      {report.risks.map((risk, index) => <article key={index} data-mi-risk={risk.level} className="md-panel md-entry">
        <h3 className="md-row"><span className="mi-level">{t(risk.level)}</span>{t("risk", { index: index + 1 })}</h3>
        <p dir="auto">{risk.reason}</p>
        <div className="mi-effects">
          <div><strong>{t("us")}</strong><p dir="auto">{risk.company}</p></div>
          <div><strong>{t("them")}</strong><p dir="auto">{risk.counterparty}</p></div>
        </div>
        {risk.evidence.map(({ key, quote }, i) => <blockquote key={i}>
          <PassageLink row={byKey.get(key)!} />
          <p className="mi-clause" dir="auto">{quote}</p>
        </blockquote>)}
      </article>)}
      {report.ticket && <div tabIndex={-1} ref={overview}>
        <ProposalImpact edits={report.edits.map(edit => ({ ...edit, location: byKey.get(edit.key)! }))} />
      </div>}
      <section className="md-panel">
        <header className="md-agreement"><h2>{t("edits", { count: report.edits.length })}</h2>
          {!report.edits.length && <p>{t("noEdits")}</p>}
        </header>
        {report.edits.map(edit => <article key={edit.id} className="md-entry" data-mi-edit={edit.key}>
          <PassageLink row={byKey.get(edit.key)!} />
          <div className="mi-diff">
            <div><strong>{t("original")}</strong><del dir="auto">{edit.original}</del></div>
            <div><strong>{t("replacement")}</strong><ins dir="auto">{edit.replacement}</ins></div>
          </div>
          <div><strong>{t("why")}</strong><p dir="auto">{edit.reason}</p></div>
          <div><strong>{t("effect")}</strong><p dir="auto">{edit.expectedEffect}</p></div>
        </article>)}
      </section>
    </div>
    <aside className="md-panel md-side md-stack">
      <div><h3 className="md-row"><LockKeyhole size={15} aria-hidden="true" />{t("privateReport")}</h3>
        <p className="md-meta">{report.model} · {t("paid", { cost: "£" + (report.pence / 100).toFixed(2) })}</p>
      </div>
      <details><summary>{t("included", { count: report.passages.length })}</summary>
        {report.passages.map(row => <PassageLink key={row.key} row={row} />)}
      </details>
      {report.ticket && <>
        <h3>{t("changes", { count: documents.size })}</h3>
        {[...documents.values()].map(row => <div className="md-row md-between" key={row.contractId}>
          <bdi>{row.contract}</bdi><strong>r{row.revision} → r{row.revision + 1}</strong>
        </div>)}
        <Button type="button" variant="outline" data-mi-overview="" onClick={() => {
          overview.current?.focus({ preventScroll: true })
          overview.current?.scrollIntoView({ block: "start" })
        }}>{t("overview")}</Button>
        <p>{t("share")}</p>
        <label className="md-check"><input type="checkbox" data-mi-ack="" checked={ack}
          onChange={e => acknowledge(e.target.checked)} />{t("ack")}</label>
        <Button type="button" data-mi-accept="" disabled={!ack} onClick={() => void accept()}>
          <Check data-icon="inline-start" aria-hidden="true" />{t("apply", { count: report.edits.length })}
        </Button>
      </>}
      <Button variant="outline" type="button" onClick={close}>{t("discard")}</Button>
    </aside>
  </div>
}
