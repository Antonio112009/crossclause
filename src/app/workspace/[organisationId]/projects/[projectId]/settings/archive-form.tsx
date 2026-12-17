// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState } from "react"
import { Button } from "@/components/ui/button"

export function ProjectArchiveForm({ action, archived }: {
  action: (_previous: string | null) => Promise<string | null>
  archived: boolean
}) {
  const [message, submit, pending] = useActionState(action, null)
  return <form className="identity-form" action={submit}>
    <Button type="submit" variant="outline" disabled={pending}>
      {pending ? "Saving…" : archived ? "Restore project" : "Archive project"}
    </Button>
    {message && <p className="identity-error" role="alert">{message}</p>}
  </form>
}
