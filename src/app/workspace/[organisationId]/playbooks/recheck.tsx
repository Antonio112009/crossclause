// SPDX-License-Identifier: AGPL-3.0-only
import { useEffect, useRef, useState } from "react"
import { useFormatter, useLocale, useTranslations } from "next-intl"
import { ArrowLeft, CheckCircle2, LoaderCircle, Play } from "lucide-react"
import { ExactRequest } from "@/components/plan-exact-request"
import { Button } from "@/components/ui/button"
import { agreementKey, type Agreement, type DashboardBook } from "@/lib/playbook-dashboard"
import type { PlaybookBatchRequest, PlaybookBatchResult } from "@/lib/playbook-batch"
import { checkPlaybooks } from "./actions"

export function BatchReview({ organisationId, actorId, book, selection, close }: {
  organisationId: string; actorId: string; book: DashboardBook; selection: Agreement[]; close: () => void
}) {
  const t = useTranslations("playbooks.dashboard")
  const plan = useTranslations("reviewPlan")
  const fmt = useFormatter()
  const locale = useLocale() === "ru" ? "ru" : "en-GB"
  const cost = (pence: number) => fmt.number(pence / 100, { currency: "GBP", style: "currency" })
  const [request] = useState<PlaybookBatchRequest>(() => ({
    playbook: { id: book.id, version: book.version }, locale,
    items: selection.map(({ projectId, contractId, revision }) => ({ projectId, contractId, revision })),
  }))
  const [result, setResult] = useState<PlaybookBatchResult>()
  const [expired, setExpired] = useState(false)
  const [running, setRunning] = useState(false)
  const lock = useRef(false)
  const quote = result?.status === "quoted" ? result : undefined
  const blocked = result?.status === "blocked" ? result : undefined
  const limits = quote ?? blocked
  const outcomes = result?.status === "finished" ? result.outcomes : undefined
  const panel = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    let cancelled = false
    checkPlaybooks(organisationId, actorId, request).then(response => {
      if (!cancelled) setResult(response)
    }).catch(() => { if (!cancelled) setResult({ status: "blocked", reason: "unavailable" }) })
    return () => { cancelled = true }
  }, [organisationId, actorId, request])

  useEffect(() => {
    if (!quote) return
    const timer = setTimeout(() => setExpired(true), Math.max(0, Date.parse(quote.expires) - Date.now()))
    return () => clearTimeout(timer)
  }, [quote])

  async function confirm() {
    if (lock.current || !quote || expired) return
    lock.current = true
    setRunning(true)
    const response = await checkPlaybooks(organisationId, actorId, { ...request, approval: quote.approval })
      .catch(() => ({ status: "blocked" as const, reason: "uncertain" as const }))
    setResult(response)
    setRunning(false)
    panel.current?.focus()
  }
  return <section className="pd-stack pd-quote" aria-busy={running || !result}>
    <div className="pd-line">
      <Button variant="ghost" data-pd-back="" disabled={running} onClick={close}>
        <ArrowLeft data-icon="inline-start" />{t("back")}
      </Button>
    </div>
    <header><h1 tabIndex={-1} ref={panel}>{t(outcomes ? "results" : "estimate")}</h1>
      <p className="pd-hint">{book.name} · v{book.version} · {t("agreements", { count: selection.length })}</p>
    </header>
    {(!result || running) && <p role="status" className="pd-line">
      <LoaderCircle size={18} className="motion-safe:animate-spin" />{t(running ? "running" : "pricing")}
    </p>}
    {blocked && <div className="pd-surface pd-pad" role="alert">
      {blocked.index !== undefined && <strong>{selection[blocked.index].title} · </strong>}
      {t("status." + blocked.reason)}
    </div>}
    {outcomes && <div className="pd-surface pd-pad pd-stack" data-pd-finished="">
      <div className="pd-line pd-between">
        <strong role="status">{t("completed", { count: outcomes.filter(row => row.status === "assessed").length, total: outcomes.length })}</strong>
        <strong>{t("charged", { cost: cost(outcomes.reduce((sum, row) => sum + (row.pence ?? 0), 0)) })}</strong>
      </div>
      {outcomes.some(row => row.status !== "assessed") && <p className="pd-hint">{t("partial")}</p>}
    </div>}
    {limits?.maxPence !== undefined && <div className="pd-surface pd-pad pd-stack">
      <div className="pd-line pd-between">
        <h2>{t("total")}</h2>
        <strong className="pd-price" data-pd-cost="" data-pence={limits.maxPence}>{cost(limits.maxPence)}</strong>
      </div>
      <div className="pd-line pd-hint">
        {limits.runPence !== undefined && <span>{t("runLimit", { cost: cost(limits.runPence) })}</span>}
        {limits.monthlyPence !== undefined && <span>{t("monthly", { cost: cost(limits.monthlyPence) })}</span>}
        {limits.availablePence !== undefined && <span>{t("available", { cost: cost(limits.availablePence) })}</span>}
      </div>
    </div>}
    {(quote || outcomes) && <div className="pd-surface">
      {selection.map((item, index) => {
        const call = quote?.quotes[index]
        const outcome = outcomes?.[index]
        return <article className="pd-call pd-pad" key={agreementKey(item)}>
          <div className="pd-line pd-between">
            <div><h3>{item.title}</h3><small>{item.project} · {plan("rev", { revision: item.revision })}</small></div>
            {call && <strong>{t("maximum", { cost: cost(call.maxPence) })}</strong>}
            {outcome?.pence !== undefined && <strong>{cost(outcome.pence)}</strong>}
          </div>
          {call && <ExactRequest call={call} />}
          {outcome && <div className="pd-line pd-result" data-state={outcome.status}>
            {outcome.status === "assessed" && <CheckCircle2 size={16} />}{t("status." + outcome.status)}
          </div>}
        </article>
      })}
    </div>}
    {quote && <footer className="pd-surface pd-pad pd-stack">
      <p>{t("consent")}</p>
      <div className="pd-line pd-between">
        {expired ? <span role="alert">{t("status.expired")}</span> :
          <small>{t("expires", { time: fmt.dateTime(new Date(quote.expires), { timeStyle: "medium" }) })}</small>}
        <Button data-pd-confirm="" disabled={running || expired} onClick={confirm}>
          <Play data-icon="inline-start" />{t("confirm", { cost: cost(quote.maxPence) })}
        </Button>
      </div>
    </footer>}
  </section>
}
