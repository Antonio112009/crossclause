// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState } from "react"
import { Button } from "@/components/ui/button"

export function RestoreSnapshotForm({ action, name }: {
  action: (_previous: string | null, form: FormData) => Promise<string | null>
  name: string
}) {
  const [message, submit, pending] = useActionState(action, null)
  return <form action={submit}>
    <Button type="submit" variant="outline" aria-label={`Restore ${name} as a new revision`} disabled={pending}>
      {pending ? "Restoring…" : "Restore as new revision"}
    </Button>
    {message && <p className="identity-error" role="alert">{message}</p>}
  </form>
}
