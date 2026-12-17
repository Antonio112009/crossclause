// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useState } from "react"
import { Button } from "@/components/ui/button"

export function ProjectHoldForm({ action, active, reasonLimit }: {
  action: (_previous: string | null, form: FormData) => Promise<string | null>
  active: boolean
  reasonLimit: number
}) {
  const [message, submit, pending] = useActionState(action, null)
  const [reason, setReason] = useState("")
  return <form className="identity-form" action={submit}>
    <fieldset disabled={pending}>
      <div className="identity-input">
        <label htmlFor="project-hold-reason">Hold reason</label>
        <textarea id="project-hold-reason" name="reason" maxLength={reasonLimit} rows={3}
          value={reason} onChange={event => setReason(event.target.value)} required />
      </div>
      {message && <p className="identity-error" role="alert">{message}</p>}
      <Button type="submit" variant="outline">
        {pending ? "Saving…" : active ? "Release hold" : "Place hold"}
      </Button>
    </fieldset>
  </form>
}
