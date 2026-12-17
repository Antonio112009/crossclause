// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState } from "react"
import { Button } from "@/components/ui/button"

export function ReviewRequestForm({ action }: { action: (_previous: string | null) => Promise<string | null> }) {
  const [message, submit, pending] = useActionState(action, null)
  return <form action={submit}>
    <Button size="sm" variant="outline" type="submit" disabled={pending}>{pending ? "Submitting…" : "Submit for review"}</Button>
    {message && <p className="identity-error" role="alert">{message}</p>}
  </form>
}
