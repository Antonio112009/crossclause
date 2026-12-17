// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useId, useState } from "react"
import { Button } from "@/components/ui/button"

export function MoveContractForm({ destinations, action }: {
  destinations: { id: string; path: string }[]
  action: (_previous: string | null, form: FormData) => Promise<string | null>
}) {
  const field = useId()
  const [selected, setSelected] = useState("")
  const [message, submit, pending] = useActionState(action, null)
  const destination = destinations.find(option => option.id === selected)

  return <details className="folder-move-form">
    <summary>Move</summary>
    <form className="identity-form" action={submit}>
      <fieldset disabled={pending}>
        <div className="identity-input">
          <label htmlFor={field}>Destination folder</label>
          <select id={field} name="folder" value={selected} onChange={event => setSelected(event.currentTarget.value)} required>
            <option value="" disabled>Choose a destination</option>
            {destinations.map(option => <option key={option.id} value={option.id}>{option.path}</option>)}
          </select>
        </div>
        {destination && <p>Destination · {destination.path}</p>}
        <Button type="submit" disabled={!destination}>{pending ? "Moving…" : "Move contract"}</Button>
      </fieldset>
      {message && <p className="identity-error" role="alert">{message}</p>}
    </form>
  </details>
}
