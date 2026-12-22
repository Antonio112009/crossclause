// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState } from "react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"

export function ApplyUndoForm({ action }: {
  action: (_previous: string | null, form: FormData) => Promise<string | null>
}) {
  const t = useTranslations("versionUndo")
  const [message, submit, pending] = useActionState(action, null)
  return <form action={submit}>
    <Button type="submit" disabled={pending}>{t(pending ? "applying" : "apply")}</Button>
    {message && <p className="identity-error" role="alert">{message}</p>}
  </form>
}
