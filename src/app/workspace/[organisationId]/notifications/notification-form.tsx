// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState } from "react"
import { Button } from "@/components/ui/button"

export function NotificationForm({ action, label, pendingLabel }: {
  action: (_previous: string | null) => Promise<string | null>
  label: string
  pendingLabel: string
}) {
  const [message, submit, pending] = useActionState(action, null)
  return <form action={submit}>
    <Button size="sm" type="submit" variant="outline" disabled={pending}>
      {pending ? pendingLabel : label}
    </Button>
    {message && <p className="identity-error" role="alert">{message}</p>}
  </form>
}
