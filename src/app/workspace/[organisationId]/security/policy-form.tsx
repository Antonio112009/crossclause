// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useId } from "react"
import { Button } from "@/components/ui/button"

export function PolicyForm({ required, field, on, off, save, saving, action }: {
  required: boolean
  field: string
  on: string
  off: string
  save: string
  saving: string
  action: (_previous: string | null, form: FormData) => Promise<string | null>
}) {
  const id = useId()
  const [message, submit, pending] = useActionState(action, null)
  return <form className="identity-form" action={submit}>
    <fieldset disabled={pending}>
      <div className="identity-input">
        <label htmlFor={id}>{field}</label>
        <select id={id} name="requireTwoFactor" defaultValue={required ? "on" : "off"}>
          <option value="on">{on}</option>
          <option value="off">{off}</option>
        </select>
      </div>
      {message && <p className="identity-error" role="alert">{message}</p>}
      <Button type="submit" variant="outline">{pending ? saving : save}</Button>
    </fieldset>
  </form>
}
