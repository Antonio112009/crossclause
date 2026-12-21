// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState } from "react"
import { Button } from "@/components/ui/button"

export function OwnershipOfferForm({ action, recipients, recipientLabel, confirmation, submitLabel, failure }: {
  action: (_previous: "failed" | null, form: FormData) => Promise<"failed" | null>
  recipients: { value: string; label: string }[]
  recipientLabel: string
  confirmation: string
  submitLabel: string
  failure: string
}) {
  const [problem, submit, pending] = useActionState(action, null)
  return <form className="identity-form mt-3 max-w-lg" action={submit}>
    <label htmlFor="ownership-recipient">{recipientLabel}</label>
    <select name="recipient" id="ownership-recipient" required defaultValue="">
      <option value="" disabled>{recipientLabel}</option>
      {recipients.map(recipient => <option key={recipient.value} value={recipient.value}>{recipient.label}</option>)}
    </select>
    <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="confirm" value="yes" required />{confirmation}</label>
    {problem && <p className="identity-error" role="alert">{failure}</p>}
    <Button type="submit" disabled={pending}>{submitLabel}</Button>
  </form>
}
