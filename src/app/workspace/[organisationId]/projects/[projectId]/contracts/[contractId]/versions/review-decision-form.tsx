// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useId, useState } from "react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { noteLength } from "@/lib/clause-notes"

export function ReviewDecisionForm({ mode, action }: {
  mode: "approve" | "return"
  action: (_previous: string | null, form: FormData) => Promise<string | null>
}) {
  const field = useId()
  const t = useTranslations("versionReview")
  const [message, submit, pending] = useActionState(action, null)
  const [reason, setReason] = useState("")
  return <details className="snapshot-copy-form">
    <summary>{t(`${mode}.summary`)}</summary>
    <form className="identity-form" action={submit}>
      <fieldset disabled={pending}>
        <div className="identity-input">
          <label htmlFor={field}>{t(`${mode}.reason`)}</label>
          <textarea id={field} name="reason" rows={3} maxLength={noteLength} required
            value={reason} onChange={event => setReason(event.target.value)} />
        </div>
        {message && <p className="identity-error" role="alert">{message}</p>}
        <Button size="sm" variant="outline" type="submit">{t(pending ? "saving" : `${mode}.submit`)}</Button>
      </fieldset>
    </form>
  </details>
}
