// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useMemo } from "react"
import { useTranslations } from "next-intl"
import { diffClauseWording } from "@/lib/clause-wording-diff"
import { incomingLimit, type NegotiationFinding } from "@/lib/negotiation"
import { isPlanNegotiation, type PlanNegotiationInput } from "@/lib/plan-negotiation"

export function PlanNegotiation({ clauses, revision, value, onChange, disabled }: {
  clauses: readonly { id: string; label: string; text: string }[]
  revision: number
  value: PlanNegotiationInput
  onChange: (value: PlanNegotiationInput) => void
  disabled: boolean
}) {
  const t = useTranslations("negotiation")
  const plan = useTranslations("reviewPlan")
  const sent = clauses.find(item => item.id === value.clause)?.text ?? ""
  const same = !!sent && sent.trim() === value.incoming.trim()
  const ready = !!sent.trim() && !same && isPlanNegotiation({ ...value, confirmed: true })
  const diff = useMemo(() => ready && diffClauseWording(sent, value.incoming), [ready, sent, value.incoming])
  return <fieldset disabled={disabled} className="grid min-w-0 grid-cols-1 gap-2">
    <legend>{t("title")}</legend>
    <label className="plan-goal-label">{t("target")}
      <select data-plan-negotiation-clause="" value={value.clause} onChange={event =>
        onChange({ ...value, clause: event.target.value, confirmed: false })}>
        <option value="">{t("pick")}</option>
        {clauses.map(item => <option key={item.id} value={item.id} disabled={!item.text.trim()}>{item.label}</option>)}
      </select>
    </label>
    {sent && <section>
      <h4>{t("sentText", { sent: revision })}</h4>
      <blockquote className="max-h-32 overflow-auto whitespace-pre-wrap" dir="auto">{diff
        ? diff.map((part, index) => part.added ? null : part.removed
          ? <del key={index} className="font-medium">{part.value}</del> : part.value)
        : sent}</blockquote>
    </section>}
    <label className="plan-goal-label">{t("incoming")}
      <textarea data-plan-incoming="" dir="auto" rows={3} maxLength={incomingLimit} autoComplete="off"
        value={value.incoming} onChange={event => onChange({ ...value, incoming: event.target.value, confirmed: false })} />
    </label>
    {diff && <section>
      <h4>{t("incomingText")}</h4>
      <blockquote className="max-h-32 overflow-auto whitespace-pre-wrap" dir="auto">{diff.map((part, index) =>
        part.removed ? null : part.added ? <ins key={index} className="text-primary">{part.value}</ins> : part.value)}</blockquote>
    </section>}
    {same && <p role="status">{t("same")}</p>}
    <p className="plan-info">{t("disclosure", { sent: revision, count: 1 })} {plan("privateReturn")}</p>
    <label className="flex items-start gap-2">
      <input data-plan-sent="" type="checkbox" className="mt-0.5 size-4 shrink-0 accent-primary" disabled={!ready}
        checked={ready && value.confirmed} onChange={event => onChange({ ...value, confirmed: event.target.checked })} />
      {plan("sentConfirmation", { revision })}
    </label>
  </fieldset>
}

export function PlanNegotiationResult({ finding }: { finding: NegotiationFinding }) {
  const t = useTranslations("negotiation")
  return <section data-plan-negotiation-result="" className="grid min-w-0 grid-cols-1 gap-2">
    <h4 className="font-semibold">{t("internal")} · {t("severity." + finding.severity)}</h4>
    <dl className="grid gap-2">
      {(["ourRisk", "theirRisk", "purpose", "rationale"] as const).map(key => <div key={key}>
        <dt className="font-medium">{t(key)}</dt>
        <dd dir="auto">{finding[key]}</dd>
      </div>)}
    </dl>
    <p className="plan-info">{t("limits")}</p>
    <section className="grid gap-2 rounded-lg border border-border p-3">
      <h4 className="font-semibold">{t("draft")}</h4>
      <p dir="auto">{finding.replyReason}</p>
      <p dir="auto">{finding.question}</p>
      {finding.counter && <div>
        <h5 className="font-medium">{t("suggestion")}</h5>
        <blockquote dir="auto">{finding.counter}</blockquote>
      </div>}
    </section>
    <p className="plan-info">{t("checkReply")}</p>
  </section>
}
