// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState } from "react"
import { Button } from "@/components/ui/button"
import { draftingBriefFields, type DraftingBrief } from "@/lib/drafting-brief"

export function DraftingBriefForm({ brief, action }: {
  brief: DraftingBrief
  action: (_previous: string | null, form: FormData) => Promise<string | null>
}) {
  const [message, submit, pending] = useActionState(action, null)
  return <form className="identity-form" action={submit}>
    <fieldset disabled={pending}>
      {draftingBriefFields.map(({ name, label, limit }) => <div className="identity-input" key={name}>
        <label htmlFor={`brief-${name}`}>{label}</label>
        <input id={`brief-${name}`} name={name} defaultValue={brief[name] ?? ""} maxLength={limit} />
      </div>)}
      {message && <p className="identity-error" role="alert">{message}</p>}
      <Button type="submit">{pending ? "Saving…" : "Save drafting brief"}</Button>
    </fieldset>
  </form>
}
