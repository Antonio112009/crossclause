// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useId } from "react"
import { Button } from "@/components/ui/button"

export function IsolationForm({ action, isolated, label, description, save, saving }: {
  action: (_previous: string | null, form: FormData) => Promise<string | null>
  isolated: boolean
  label: string
  description: string
  save: string
  saving: string
}) {
  const [message, submit, pending] = useActionState(action, null)
  const descriptionId = useId()

  return <form className="isolation-form" action={submit}>
    <label className="clause-link-wording">
      <input type="checkbox" name="isolated" defaultChecked={isolated} aria-describedby={descriptionId} />
      {label}
    </label>
    <Button type="submit" variant="outline" disabled={pending}>{pending ? saving : save}</Button>
    <p className="isolation-description" id={descriptionId}>{description}</p>
    {message && <p className="identity-error" role="alert">{message}</p>}
  </form>
}
