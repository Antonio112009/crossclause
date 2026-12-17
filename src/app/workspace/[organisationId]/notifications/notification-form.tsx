// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState } from "react"
import { Button } from "@/components/ui/button"

export function NotificationForm({ action, read }: {
  action: (_previous: string | null) => Promise<string | null>
  read: boolean
}) {
  const [message, submit, pending] = useActionState(action, null)
  return <form action={submit}>
    <Button size="sm" type="submit" variant="outline" disabled={pending}>
      {pending ? "Saving…" : read ? "Mark unread" : "Mark read"}
    </Button>
    {message && <p className="identity-error" role="alert">{message}</p>}
  </form>
}
