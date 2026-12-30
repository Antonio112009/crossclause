// SPDX-License-Identifier: AGPL-3.0-only
import { useTranslations } from "next-intl"
import { ArrowUpRight, FileCheck2 } from "lucide-react"
import { contractLink } from "@/lib/contract-links"
import { compareDealReports, type DealFinding, type DealReport, type DealResult } from "@/lib/deal-consistency"

export type AcceptedDeal = {
  revision: number
  targeted: number[]
  before: DealFinding[]
  status?: DealResult["status"]
}

export function DealRecheck({ accepted, report, href }: { accepted: AcceptedDeal; report?: DealReport; href: string }) {
  const t = useTranslations("dealRecheck")
  const deal = useTranslations("deal")
  const semantic = useTranslations("semanticReview")
  const clause = useTranslations("dealResolution")
  const { revision, before, targeted, status } = accepted
  const { changes, extra } = compareDealReports(before, report?.findings ?? [], targeted)
  return <section className="deal-sheet deal-stack" data-deal-saved={revision} aria-labelledby="deal-saved">
    <div className="deal-row deal-space">
      <h2 id="deal-saved" tabIndex={-1}><FileCheck2 aria-hidden="true" />{t("saved", { revision })}</h2>
      <a className="deal-link" href={contractLink(href, { revision })} target="_blank" rel="noopener noreferrer">
        {t("open")}<ArrowUpRight aria-hidden="true" />
      </a>
    </div>
    {!status ? <p>{t("skipped")}</p> : !report ? <div className="deal-notice" role="alert">
      <p>{t("failed")}</p>
      {status !== "reviewed" && status !== "preview" && <p>
        {["denied", "invalid", "withheld", "empty", "size"].includes(status)
          ? deal(`errors.${status}`) : semantic(`errors.${status}`)}
      </p>}
    </div> : <>
      <h3>{t("compared", { before: revision - 1, after: revision })}</h3>
      {changes.map(({ id, old, quote, state }) =>
        <div className="deal-item" data-deal-after={state} key={id}>
          <h4>{deal(`topic.${old.topic}`)} · {clause("clause", { number: old.clause! })} · {deal("reference", { number: old.source })}</h4>
          <div className="deal-comparison" data-quote={!!quote}>
            <div><h4>{t("prior")}</h4><blockquote dir="auto">{old.wording}</blockquote></div>
            {quote && <div><h4>{t("savedQuote")}</h4><blockquote dir="auto">{quote}</blockquote></div>}
            <div><h4>{t("term")}</h4><blockquote dir="auto">{old.term}</blockquote></div>
          </div>
          <p>{t(state)}</p>
        </div>)}
      {extra > 0 && <p className="deal-notice">{t("extra", { count: extra })}</p>}
    </>}
  </section>
}
