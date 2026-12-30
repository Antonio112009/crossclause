// SPDX-License-Identifier: AGPL-3.0-only
import { useState, type ReactNode } from "react"
import { useTranslations } from "next-intl"
import { ArrowUpRight, FileSearch, LockKeyhole } from "lucide-react"
import { isClauseId } from "@/lib/contract"
import { contractLink } from "@/lib/contract-links"
import type { DealFinding, DealResult, DealVersion } from "@/lib/deal-consistency"
import type { Evidence } from "./deal-source"

const order = ["conflict", "missing", "unclear", "exception", "aligned"] as const

type Props = {
  result: Extract<DealResult, { status: "reviewed" }>
  sources: Evidence[]
  current: DealVersion
  href: string
  children?: ReactNode
}

export function DealResults({ result, sources, current, href, children }: Props) {
  const t = useTranslations("deal")
  const [filter, setFilter] = useState("")
  const { findings } = result
  const counts = order.map(status => ({ status, total: findings.filter(row => row.status === status).length }))
  const shown = findings.filter(item => !filter || filter === item.status)
    .sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status))
  return <section data-deal-results="" className="deal-stack" aria-labelledby="deal-findings">
    <div className="deal-row deal-space">
      <h2 tabIndex={-1} id="deal-findings"><FileSearch aria-hidden="true" />{t("report", { count: findings.length })}</h2>
      <label className="deal-row">
        <span className="deal-caption">{t("show")}</span>
        <select value={filter} onChange={event => setFilter(event.target.value)} data-deal-filter="">
          <option value="">{t("all")}</option>
          {counts.filter(item => item.total).map(({ status, total }) =>
            <option value={status} key={status}>{t(`status.${status}`)} · {total}</option>)}
        </select>
      </label>
    </div>
    <p className="deal-caption deal-row"><LockKeyhole aria-hidden="true" />{t("limits")}</p>
    {children}
    {shown.map((item, index) => <Finding key={index} item={item} source={sources[item.source - 1]}
      current={current} href={href} />)}
  </section>
}

function Finding({ item, source, current, href }: { item: DealFinding; source: Evidence; current: DealVersion; href: string }) {
  const t = useTranslations("deal")
  const clause = current.clauses.find(entry => entry.clause === item.clause)
  const target = contractLink(href, {
    revision: current.revision, clause: clause && isClauseId(clause.id) ? clause.id : undefined,
  })
  return <article className="deal-sheet deal-stack" data-deal-finding={item.status}>
    <div className="deal-row deal-space">
      <h3>{t(`topic.${item.topic}`)}</h3>
      <strong className="deal-status">{t(`status.${item.status}`)}</strong>
    </div>
    <div className="deal-comparison">
      <div>
        <h4><a href={"#deal-source-" + item.source}>{t("reference", { number: item.source })} · <bdi>{source.label}</bdi></a></h4>
        <p className="deal-caption">{t(`standing.${source.input.standing}`)} · {t(`priority.${source.input.priority}`)}</p>
        <blockquote dir="auto" data-deal-quote="">{item.term}</blockquote>
      </div>
      <div>
        <h4><a href={target} data-deal-target="" target="_blank" rel="noopener noreferrer">
          {clause ? <bdi>{clause.clause}. {clause.heading}</bdi> : t("whole")} <ArrowUpRight aria-hidden="true" />
        </a></h4>
        <p className="deal-caption">{t("version", { number: current.revision })}</p>
        {clause ? <blockquote dir="auto" data-deal-wording="">{item.wording}</blockquote> :
          <p className="deal-caption">{t("noQuote")}</p>}
      </div>
    </div>
    <div className="deal-note">
      <h4>{t("impact")}</h4><p dir="auto">{item.impact}</p>
      <h4>{t("action")}</h4><p dir="auto">{item.action}</p>
    </div>
  </article>
}
