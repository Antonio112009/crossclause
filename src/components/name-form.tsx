// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useId, useState } from "react"
import { Button } from "@/components/ui/button"

export function NameForm({ action, label, createLabel, nameLimit, initialName = "", pendingLabel = "Creating…", inputId }: {
  action: (_previous: string | null, form: FormData) => Promise<string | null>
  label: string
  createLabel: string
  nameLimit: number
  initialName?: string
  pendingLabel?: string
  inputId?: string
}) {
  const [message, submit, pending] = useActionState(action, null)
  const [name, setName] = useState(initialName)
  const generatedId = useId()
  const id = inputId ?? generatedId

  return <form className="project-form identity-form" action={submit}>
    <label htmlFor={id}>{label}</label>
    <div className="project-form-row">
      <input id={id} name="name" value={name} onChange={event => setName(event.target.value)} maxLength={nameLimit} required />
      <Button type="submit" disabled={pending}>{pending ? pendingLabel : createLabel}</Button>
    </div>
    {message && <p className="identity-error" role="alert">{message}</p>}
  </form>
}
