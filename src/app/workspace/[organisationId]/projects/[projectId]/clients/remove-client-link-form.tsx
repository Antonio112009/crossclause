// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState } from "react"
import { Button, buttonVariants } from "@/components/ui/button"

export function RemoveClientLinkForm({ label, confirmation, submitLabel, action }: {
  label: string
  confirmation: string
  submitLabel: string
  action: (_previous: string | null) => Promise<string | null>
}) {
  const [error, submit, pending] = useActionState(action, null)
  return <details>
    <summary className={buttonVariants({ variant: "outline", size: "sm" })}>{label}</summary>
    <form action={submit} className="mt-2 grid max-w-64 gap-2">
      <p>{confirmation}</p>
      <Button type="submit" variant="destructive" size="sm" disabled={pending}>{submitLabel}</Button>
      {error && <p className="identity-error" role="alert">{error}</p>}
    </form>
  </details>
}
