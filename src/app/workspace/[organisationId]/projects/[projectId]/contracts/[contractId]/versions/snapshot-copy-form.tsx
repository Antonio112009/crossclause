// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useState } from "react"
import { Button } from "@/components/ui/button"
import { variableValueLimit, type TextVariable } from "@/lib/text-variables"

export function SnapshotCopyForm({ initialName, nameLimit, variables, action }: {
  initialName: string; nameLimit: number; variables: TextVariable[]
  action: (_previous: string | null, form: FormData) => Promise<string | null>
}) {
  const [message, submit, pending] = useActionState(action, null)
  const [title, setTitle] = useState(initialName)
  const [values, setValues] = useState(() => Object.fromEntries(variables.map(field => [field.id, field.value])))

  return <form className="identity-card identity-form" action={submit}>
    <div className="identity-input">
      <label htmlFor="copy-name">New draft title</label>
      <input id="copy-name" name="name" value={title} onChange={event => setTitle(event.target.value)} required maxLength={nameLimit} />
    </div>
    {variables.length ? <fieldset className="identity-form" aria-label="Text variables">
      <legend>Text variables</legend>
      {variables.map(field => <div className="identity-input" key={field.id}>
        <label htmlFor={"copy-variable-" + field.id}>{field.name}</label>
        <input id={"copy-variable-" + field.id} name={"copy-variable-" + field.id} value={values[field.id]}
          required maxLength={variableValueLimit} onChange={event => {
            const value = event.target.value
            setValues(current => ({ ...current, [field.id]: value }))
          }} />
      </div>)}
    </fieldset> : <p>This snapshot contains no text variables.</p>}
    <Button type="submit" disabled={pending}>{pending ? "Creating…" : "Create copy"}</Button>
    {message && <p className="identity-error" role="alert">{message}</p>}
  </form>
}
