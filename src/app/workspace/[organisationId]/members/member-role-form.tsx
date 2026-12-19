// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useId, useState } from "react"
import { Button, buttonVariants } from "@/components/ui/button"
import type { InvitationRole } from "@/server/project-invitations"

export function MemberRoleForm({ action, label, confirmation, field, submitLabel, stale, unavailable, currentRole, roles }: {
  action: (_previous: "stale" | "unavailable" | null, form: FormData) => Promise<"stale" | "unavailable" | null>
  label: string
  confirmation: string
  field: string
  submitLabel: string
  stale: string
  unavailable: string
  currentRole: InvitationRole
  roles: { value: InvitationRole; label: string }[]
}) {
  const id = useId()
  const [role, setRole] = useState<string>(currentRole)
  const [problem, submit, pending] = useActionState(action, null)
  return <details>
    <summary className={buttonVariants({ variant: "outline", size: "sm" })}>{label}</summary>
    <form action={submit} className="mt-2 grid max-w-64 gap-2">
      <p>{confirmation}</p>
      <div className="identity-input">
        <label htmlFor={id}>{field}</label>
        <select id={id} name="role" value={role} onChange={event => setRole(event.currentTarget.value)} disabled={pending}>
          {roles.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </div>
      <Button type="submit" size="sm" disabled={pending || role === currentRole}>{submitLabel}</Button>
      {problem && <p className="identity-error" role="alert">{problem === "stale" ? stale : unavailable}</p>}
    </form>
  </details>
}
