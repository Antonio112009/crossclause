// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useId, useState } from "react"
import { Button } from "@/components/ui/button"
import { governingLawName, governingLawNameLimit, governingLaws, parseGoverningLaw } from "@/lib/governing-law"

export function DraftCreationForm({ action, createLabel, nameLimit, starterLaw }: {
  action: (_previous: string | null, form: FormData) => Promise<string | null>
  createLabel: string
  nameLimit: number
  starterLaw?: { code: string; name: string }
}) {
  const [message, submit, pending] = useActionState(action, null)
  const [title, setTitle] = useState("")
  const [law, setLaw] = useState("")
  const [customName, setCustomName] = useState("")
  const field = useId()
  const selected = parseGoverningLaw(law, customName)
  const selectedName = governingLawName(selected ?? null)
  const mismatch = starterLaw && selected && selected.code !== starterLaw.code && selectedName !== starterLaw.name

  return <form className="identity-form draft-creation-form" action={submit}>
    <fieldset disabled={pending}>
      <div className="identity-input">
        <label htmlFor={field + "-title"}>Contract title</label>
        <input id={field + "-title"} name="name" value={title} onChange={event => setTitle(event.target.value)}
          required maxLength={nameLimit} />
      </div>
      <div className="identity-input">
        <label htmlFor={field + "-law"}>Governing law</label>
        <select id={field + "-law"} name="governingLaw" value={law} onChange={event => setLaw(event.target.value)}>
          <option value="">Choose later</option>
          {Object.entries(governingLaws).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
          <option value="other">Other legal system</option>
        </select>
      </div>
      {law === "other" && <div className="identity-input">
        <label htmlFor={field + "-custom"}>Name of legal system</label>
        <input id={field + "-custom"} name="customLaw" value={customName} onChange={event => setCustomName(event.target.value)}
          required maxLength={governingLawNameLimit} />
      </div>}
      {mismatch && <p className="draft-law-mismatch" role="status">
        This starter is scoped to {starterLaw.name}. The draft will record {selectedName} as the governing law.
      </p>}
      {message && <p className="identity-error" role="alert">{message}</p>}
      <Button type="submit">{pending ? "Creating…" : createLabel}</Button>
    </fieldset>
  </form>
}
