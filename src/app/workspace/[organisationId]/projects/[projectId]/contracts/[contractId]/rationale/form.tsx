// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useId, useState } from "react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import {
  rationaleReasonLimit, rationaleReferenceLimit, rationaleSourceLimit, rationaleSourceNoteLimit,
  type RationaleOutcome, type RationaleResult, type RationaleSource,
} from "@/lib/clause-rationale"

export function RationaleForm({ action, changed, previous, initialReason }: {
  action: (_previous: RationaleResult | null, form: FormData) => Promise<RationaleResult>
  changed: boolean
  previous?: { outcome: RationaleOutcome; reason: string; sources: RationaleSource[] }
  initialReason?: string
}) {
  const t = useTranslations("clauseRationale")
  const prefix = useId()
  const [result, submit, pending] = useActionState(action, null)
  const [reason, setReason] = useState(previous?.reason ?? initialReason ?? "")
  const blankSource = { reference: "", note: "" }
  const [sources, setSources] = useState<RationaleSource[]>(previous?.sources.length ? previous.sources : [blankSource])
  const [outcome, setOutcome] = useState(previous?.outcome ?? (changed && initialReason === undefined ? "change" : "keep"))
  const outcomes = previous ? [previous.outcome, "superseded"] as const
    : changed ? ["change", "keep", "declined"] as const : ["keep", "declined"] as const

  return <form className="identity-form mt-3 max-w-none" action={submit}>
    <div className="identity-input">
      <label htmlFor={prefix + "-decision"}>{t("decision")}</label>
      <select id={prefix + "-decision"} name="outcome" value={outcome}
        onChange={event => setOutcome(event.target.value as RationaleOutcome)}>
        {outcomes.map(kind => <option key={kind} value={kind}>{t(previous && kind !== "superseded" ? "correct" : `outcome.${kind}`)}</option>)}
      </select>
    </div>
    <div className="identity-input">
      <label htmlFor={prefix + "-reason"}>{t("reason")}</label>
      <textarea id={prefix + "-reason"} name="reason" rows={3} value={reason} onChange={event => setReason(event.target.value)}
        maxLength={rationaleReasonLimit} required />
    </div>
    <details className="snapshot-signing-form">
      <summary>{t("sourcesOptional")}</summary>
      {sources.map((source, position) => <fieldset key={position} className="mt-3 space-y-3">
        <legend className="font-medium">{t("source", { number: position + 1 })}</legend>
        {(["reference", "note"] as const).map(field => <div key={field} className="identity-input">
          <label htmlFor={`${prefix}-${field}-${position}`}>{t(field)}</label>
          <input id={`${prefix}-${field}-${position}`} name={field === "note" ? "sourceNote" : field} value={source[field]}
            maxLength={field === "note" ? rationaleSourceNoteLimit : rationaleReferenceLimit}
            onChange={event => setSources(existing => existing.map((item, index) =>
              position === index ? { ...item, [field]: event.target.value } : item))} />
        </div>)}
      </fieldset>)}
      {sources.length < rationaleSourceLimit && <Button type="button" className="mt-3" variant="outline"
        onClick={() => setSources(existing => [...existing, blankSource])}>{t("addSource")}</Button>}
    </details>
    <Button type="submit" disabled={pending}>{t(pending ? "saving" : "save")}</Button>
    {result && result !== "saved" && <p className="identity-error" role="alert">{t(result)}</p>}
  </form>
}
