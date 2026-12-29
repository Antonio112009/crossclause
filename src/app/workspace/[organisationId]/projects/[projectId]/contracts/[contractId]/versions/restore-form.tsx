// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState } from "react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"

export function RestoreSnapshotForm({ action, name }: {
  action: (_previous: string | null, form: FormData) => Promise<string | null>
  name: string
}) {
  const t = useTranslations("versionActions.restore")
  const [message, submit, pending] = useActionState(action, null)
  return <form action={submit}>
    <Button type="submit" variant="outline" aria-label={t("snapshot", { name })} disabled={pending}>
      {t(pending ? "pending" : "submit")}
    </Button>
    {message && <p className="identity-error" role="alert">{message}</p>}
  </form>
}
