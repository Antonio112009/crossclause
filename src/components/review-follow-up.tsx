// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useState } from "react"
import { ArrowRight, Plus, X } from "lucide-react"
import { useFormatter, useLocale, useTranslations } from "next-intl"
import { reviewFromChat } from "@/app/workspace/chat-review-plan"
import { Button } from "@/components/ui/button"
import type { PlanKind, PlanPreview, PlanTarget, ReviewPlanRequest } from "@/lib/chat-review-plan"
import type { ReviewCheckpoint, RevisionChoice } from "@/lib/review-continuation"

type Props = {
  previous: ReviewCheckpoint
  target: PlanTarget
  conversation: string
  revise: (choice: RevisionChoice) => void
  settings?: Pick<ReviewPlanRequest, "profile" | "route" | "depth">
  paused?: boolean
}

export function ReviewFollowUp({ previous, target, conversation, settings, revise, paused }: Props) {
  const t = useTranslations("reviewPlan")
  const format = useFormatter()
  const locale = useLocale() === "ru" ? "ru" : "en-GB"
  const [hidden, setHidden] = useState(false)
  const [prices, setPrices] = useState<Partial<Record<PlanKind, number | "budget" | "interrupted" | "noAccess">>>({})
  const [loading, setLoading] = useState<PlanKind>()
  const { latest, goal, after, offers } = previous

  // Estimate a single extra check on demand. Discard the token. Never create a
  // source lookup, infer a fact selection or supply client wording to price it.
  async function estimate(kind: PlanKind) {
    if (loading || !["review", "attack", "simulation"].includes(kind)) return
    setLoading(kind)
    try {
      const quote = await reviewFromChat(target, { conversation, after, goal, locale, role: latest.role,
        revision: latest.revision, profile: "difficult", ...settings, steps: [kind],
        ...(kind === "simulation" && { issue: goal }) })
      const price = quote.status === "preview" ? quote.maxPence : quote.status === "budget" ? "budget" :
        quote.status === "stale" ? "interrupted" : "noAccess"
      setPrices(values => ({ ...values, [kind]: price }))
    } catch {
      setPrices(values => ({ ...values, [kind]: "noAccess" }))
    } finally {
      setLoading(undefined)
    }
  }
  if (hidden || !offers.length) return <div className="plan-actions">
    <Button type="button" variant="outline" size="sm" data-plan-revise="" onClick={() => revise({ previous })}>
      {t("revise")}<ArrowRight data-icon="inline-end" />
    </Button>
  </div>
  return <section className="review-follow-up" data-plan-offers="">
    <div className="flex items-center justify-between gap-2">
      <h4>{t("followUps")}</h4>
      <Button type="button" size="icon-xs" variant="ghost" data-plan-dismiss="" aria-label={t("hideOffers")}
        title={t("hideOffers")} onClick={() => setHidden(true)}><X /></Button>
    </div>
    <p className="plan-info">{t(paused ? "paused" : "localHelp")}</p>
    {offers.map(add => {
      const { kind } = add
      const price = kind === "integrity" || kind === "memory" || kind === "scenarios" ? 0 : prices[kind]
      const setup = kind === "research" || kind === "negotiation" || (kind === "simulation" && goal.length > 1500)
      return <section className="review-offer" key={kind}>
        <small>{t("basedOn", { check: t("kind." + add.source) })}
          {add.clause && previous.labels.has(add.clause) && <> · <bdi>{previous.labels.get(add.clause)}</bdi></>}
        </small>
        <strong>{t("kind." + kind)}</strong>
        <p>{add.reason}</p>
        <div className="plan-actions">
          <Button type="button" variant="outline" size="sm" data-plan-add={kind} onClick={() => revise({ previous, add })}>
            <Plus data-icon="inline-start" />{t("addCheck")}
          </Button>
          {setup ? <small>{t("setupFirst")}</small> : price === undefined ?
            <Button type="button" variant="ghost" size="sm" data-plan-estimate={kind} disabled={!!loading}
              onClick={() => estimate(kind)}>{t(loading === kind ? "pricing" : "quoteCheck")}</Button> :
            <span role="status" data-plan-estimated={kind}>
              {typeof price === "number" ? t("est", { cost: format.number(price / 100, { style: "currency", currency: "GBP" }) }) : t(price)}
            </span>}
        </div>
        {typeof price === "number" && price > 0 && <small>{t("estimateHint")}</small>}
      </section>
    })}
    <Button type="button" size="sm" variant="link" data-plan-revise="" onClick={() => revise({ previous })}>{t("revise")}</Button>
  </section>
}

export function RevisedCost({ previous, quote }: { previous: ReviewCheckpoint; quote: PlanPreview }) {
  const t = useTranslations("reviewPlan")
  const format = useFormatter()
  const cost = (value: number) => format.number(value / 100, { style: "currency", currency: "GBP" })
  const old = previous.latest.remainderPence
  const prior = quote.priorPence ?? previous.spent
  const total = prior + quote.maxPence
  return <dl className="revised-cost">
    <dt>{t("savedCost")}</dt><dd>{cost(prior)}</dd>
    {old !== undefined && <>
      <dt>{t("oldMaximum")}</dt><dd>{cost(old)}</dd>
      <dt>{t("difference")}</dt>
      <dd data-plan-delta="" data-pence={quote.maxPence - old}>{quote.maxPence > old ? "+" : ""}{cost(quote.maxPence - old)}</dd>
    </>}
    <dt>{t("overall")}</dt><dd data-plan-overall="" data-pence={total}>{cost(total)}</dd>
  </dl>
}
