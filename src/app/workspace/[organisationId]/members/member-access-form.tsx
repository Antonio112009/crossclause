// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState } from "react"
import { Button, buttonVariants } from "@/components/ui/button"

export function MemberAccessForm({ action, label, confirmation, submitLabel, failure, variant }: {
  action: (_previous: "failed" | null) => Promise<"failed" | null>
  label: string
  confirmation: string
  submitLabel: string
  failure: string
  variant: "default" | "destructive"
}) {
  const [problem, submit, pending] = useActionState(action, null)
  return <details>
    <summary className={buttonVariants({ variant: "outline", size: "sm" })}>{label}</summary>
    <form action={submit} className="mt-2 grid max-w-64 gap-2">
      <p>{confirmation}</p>
      <Button type="submit" variant={variant} size="sm" disabled={pending}>{submitLabel}</Button>
      {problem && <p className="identity-error" role="alert">{failure}</p>}
    </form>
  </details>
}
