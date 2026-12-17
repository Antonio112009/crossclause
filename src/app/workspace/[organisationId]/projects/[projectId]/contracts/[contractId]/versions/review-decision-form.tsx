// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useId, useState } from "react"
import { Button } from "@/components/ui/button"
import { noteLength } from "@/lib/clause-notes"

const labels = {
  approve: { summary: "Approve internally", reason: "Reason for approving this snapshot", submit: "Approve snapshot" },
  return: { summary: "Return for revision", reason: "Reason for returning this snapshot", submit: "Return snapshot" },
} as const

export function ReviewDecisionForm({ mode, action }: {
  mode: keyof typeof labels
  action: (_previous: string | null, form: FormData) => Promise<string | null>
}) {
  const field = useId()
  const label = labels[mode]
  const [message, submit, pending] = useActionState(action, null)
  const [reason, setReason] = useState("")
  return <details className="snapshot-copy-form">
    <summary>{label.summary}</summary>
    <form className="identity-form" action={submit}>
      <fieldset disabled={pending}>
        <div className="identity-input">
          <label htmlFor={field}>{label.reason}</label>
          <textarea id={field} name="reason" rows={3} maxLength={noteLength} required
            value={reason} onChange={event => setReason(event.target.value)} />
        </div>
        {message && <p className="identity-error" role="alert">{message}</p>}
        <Button size="sm" variant="outline" type="submit">{pending ? "Saving…" : label.submit}</Button>
      </fieldset>
    </form>
  </details>
}
