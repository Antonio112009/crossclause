// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useId, useState } from "react"
import { Button } from "@/components/ui/button"
import { noteLength } from "@/lib/clause-notes"
import { integrityDecisionOutcomes } from "@/lib/integrity-decisions"

export function FindingDecisionForm({ hasDecision, action }: {
  hasDecision: boolean
  action: (_previous: string | null, form: FormData) => Promise<string | null>
}) {
  const [message, submit, pending] = useActionState(action, null)
  const [outcome, setOutcome] = useState("")
  const [reason, setReason] = useState("")
  const field = useId()
  return <details className="snapshot-signing-form">
    <summary>{hasDecision ? "Change decision" : "Record decision"}</summary>
    <form className="identity-form" action={submit}>
      <fieldset disabled={pending}>
        <div className="identity-input">
          <label htmlFor={field + "-outcome"}>Decision</label>
          <select id={field + "-outcome"} name="outcome" value={outcome} onChange={event => setOutcome(event.target.value)} required>
            <option value="">Choose a decision</option>
            {Object.entries(integrityDecisionOutcomes).map(([id, label]) => (id !== "reopened" || hasDecision) &&
              <option key={id} value={id}>{label}</option>)}
          </select>
        </div>
        <div className="identity-input">
          <label htmlFor={field + "-reason"}>Reason for this decision</label>
          <textarea id={field + "-reason"} name="reason" value={reason} onChange={event => setReason(event.target.value)}
            required maxLength={noteLength} rows={3} />
        </div>
        {message && <p className="identity-error" role="alert">{message}</p>}
        <Button type="submit">{pending ? "Saving…" : "Save decision"}</Button>
      </fieldset>
    </form>
  </details>
}
