// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useId, useState } from "react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { noteLength } from "@/lib/clause-notes"
import { integrityDecisionOutcomes } from "@/lib/integrity-decisions"

export function FindingDecisionForm({ hasDecision, action }: {
  hasDecision: boolean
  action: (_previous: string | null, form: FormData) => Promise<string | null>
}) {
  const t = useTranslations("integrityFindings.decision")
  const outcomes = useTranslations("integrityFindings.outcomes")
  const [message, submit, pending] = useActionState(action, null)
  const [outcome, setOutcome] = useState("")
  const [reason, setReason] = useState("")
  const field = useId()
  return <details className="snapshot-signing-form">
    <summary>{t(hasDecision ? "change" : "record")}</summary>
    <form className="identity-form" action={submit}>
      <fieldset disabled={pending}>
        <div className="identity-input">
          <label htmlFor={field + "-outcome"}>{t("label")}</label>
          <select id={field + "-outcome"} name="outcome" value={outcome} onChange={event => setOutcome(event.target.value)} required>
            <option value="">{t("choose")}</option>
            {Object.keys(integrityDecisionOutcomes).map(id => (id !== "reopened" || hasDecision) &&
              <option key={id} value={id}>{outcomes(id)}</option>)}
          </select>
        </div>
        <div className="identity-input">
          <label htmlFor={field + "-reason"}>{t("reason")}</label>
          <textarea id={field + "-reason"} name="reason" value={reason} onChange={event => setReason(event.target.value)}
            required maxLength={noteLength} rows={3} />
        </div>
        {message && <p className="identity-error" role="alert">{message}</p>}
        <Button type="submit">{t(pending ? "saving" : "save")}</Button>
      </fieldset>
    </form>
  </details>
}
