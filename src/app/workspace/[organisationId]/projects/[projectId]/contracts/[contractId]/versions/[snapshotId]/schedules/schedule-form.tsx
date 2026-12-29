// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, type ReactNode } from "react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"

export function ScheduleForm({ action, label, children }: {
  action: (_previous: string | null, form: FormData) => Promise<string | null>
  label: string
  children?: ReactNode
}) {
  const t = useTranslations("snapshotSchedules")
  const [message, submit, pending] = useActionState(action, null)
  return <form action={submit} className={children ? "identity-form project-form-row" : undefined}>
    {children}
    <Button size="sm" variant="outline" type="submit" disabled={pending}>{pending ? t("saving") : label}</Button>
    {message && <p className="identity-error" role="alert">{message}</p>}
  </form>
}
