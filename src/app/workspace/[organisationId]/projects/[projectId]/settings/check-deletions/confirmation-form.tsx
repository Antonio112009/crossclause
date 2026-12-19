// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState } from "react"
import { Button } from "@/components/ui/button"

export function IntegrityDeletionConfirmationForm({ action, confirm, submitLabel, pendingLabel }: {
  action: (_previous: string | null, form: FormData) => Promise<string | null>
  confirm: string
  submitLabel: string
  pendingLabel: string
}) {
  const [message, submit, pending] = useActionState(action, null)

  return <form className="identity-form mt-3" action={submit}>
    <fieldset disabled={pending}>
      <label className="flex items-start gap-2 text-sm">
        <input type="checkbox" name="confirm" value="yes" required /> {confirm}
      </label>
      {message && <p className="identity-error" role="alert">{message}</p>}
      <Button type="submit" variant="outline">{pending ? pendingLabel : submitLabel}</Button>
    </fieldset>
  </form>
}
