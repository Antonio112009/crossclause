// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState } from "react"
import { Button } from "@/components/ui/button"

export function RemoveTagForm({ action, label }: {
  action: (_previous: string | null, form: FormData) => Promise<string | null>
  label: string
}) {
  const [message, submit, pending] = useActionState(action, null)
  return <form action={submit}>
    <Button size="sm" variant="outline" type="submit" disabled={pending} aria-label={`Remove tag ${label}`}>
      {pending ? "Removing…" : "Remove"}
    </Button>
    {message && <p className="identity-error" role="alert">{message}</p>}
  </form>
}
