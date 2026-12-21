// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useState } from "react"
import { Button } from "@/components/ui/button"

type SaveError = "stale" | "invalid" | "unavailable"

export function BankDetailsForm({ action, initial, limit, label, help, saveLabel, errors }: {
  action: (_previous: SaveError | null, form: FormData) => Promise<SaveError | null>
  initial: string
  limit: number
  label: string
  help: string
  saveLabel: string
  errors: Record<SaveError, string>
}) {
  const [problem, submit, pending] = useActionState(action, null)
  const [instructions, setInstructions] = useState(initial)
  return <form className="identity-form mt-3 max-w-lg" action={submit}>
    <div className="identity-input">
      <label htmlFor="bank-instructions">{label}</label>
      <textarea id="bank-instructions" name="instructions" value={instructions} maxLength={limit}
        className="min-h-28 rounded-md border bg-background p-2" aria-describedby="bank-instructions-help"
        autoComplete="off" spellCheck={false} onChange={event => setInstructions(event.target.value)} />
      <p id="bank-instructions-help" className="text-sm text-muted-foreground">{help}</p>
    </div>
    {problem && <p role="alert" className="identity-error">{errors[problem]}</p>}
    <Button type="submit" disabled={pending}>{saveLabel}</Button>
  </form>
}
