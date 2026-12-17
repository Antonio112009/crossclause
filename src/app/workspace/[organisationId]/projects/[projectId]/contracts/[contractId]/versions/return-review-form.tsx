// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useId, useState } from "react"
import { Button } from "@/components/ui/button"
import { noteLength } from "@/lib/clause-notes"

export function ReturnReviewForm({ action }: {
  action: (_previous: string | null, form: FormData) => Promise<string | null>
}) {
  const field = useId()
  const [message, submit, pending] = useActionState(action, null)
  const [reason, setReason] = useState("")
  return <details className="snapshot-copy-form">
    <summary>Return for revision</summary>
    <form className="identity-form" action={submit}>
      <fieldset disabled={pending}>
        <div className="identity-input">
          <label htmlFor={field}>Reason for returning this snapshot</label>
          <textarea id={field} name="reason" rows={3} maxLength={noteLength} required
            value={reason} onChange={event => setReason(event.target.value)} />
        </div>
        {message && <p className="identity-error" role="alert">{message}</p>}
        <Button size="sm" variant="outline" type="submit">{pending ? "Saving…" : "Return snapshot"}</Button>
      </fieldset>
    </form>
  </details>
}
