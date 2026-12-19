// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState } from "react"
import { Button } from "@/components/ui/button"

export function ConfirmNameCopyForm({ action, label, pendingLabel }: {
  action: (_previous: string | null) => Promise<string | null>
  label: string
  pendingLabel: string
}) {
  const [error, submit, pending] = useActionState(action, null)
  return <form className="identity-form" action={submit}>
    <Button type="submit" disabled={pending}>{pending ? pendingLabel : label}</Button>
    {error && <p className="identity-error" role="alert">{error}</p>}
  </form>
}
