// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useId, useState } from "react"
import { Button } from "@/components/ui/button"

export function CompanyProfileSelectionForm({ selected, options, label, open, save, action }: {
  selected: number | null
  options: { version: number; label: string }[]
  label: string
  open: string
  save: string
  action: (_previous: string | null, form: FormData) => Promise<string | null>
}) {
  const field = useId()
  const initial = selected === null ? "" : String(selected)
  const [version, setVersion] = useState(initial)
  const [error, submit, pending] = useActionState(action, null)
  return <form className="identity-form" action={submit}>
    <fieldset disabled={pending}>
      <div className="identity-input">
        <label htmlFor={field}>{label}</label>
        <select id={field} name="profileVersion" value={version} onChange={event => setVersion(event.target.value)}>
          <option value="">{open}</option>
          {options.map(option => <option key={option.version} value={option.version}>{option.label}</option>)}
        </select>
      </div>
      {error && <p className="identity-error" role="alert">{error}</p>}
      <Button type="submit" disabled={version === initial}>{save}</Button>
    </fieldset>
  </form>
}
