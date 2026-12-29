// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useId, useState } from "react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { noteLength } from "@/lib/clause-notes"

export function SigningForm({ declaration, action }: {
  declaration?: { signedOn: string; explanation: string }
  action: (_previous: string | null, form: FormData) => Promise<string | null>
}) {
  const t = useTranslations("versionActions.signing")
  const [message, submit, pending] = useActionState(action, null)
  const [signedOn, setSignedOn] = useState(declaration?.signedOn ?? "")
  const [explanation, setExplanation] = useState(declaration?.explanation ?? "")
  const fieldId = useId()

  return <details className="snapshot-signing-form">
    <summary>{t(declaration ? "correct" : "record")}</summary>
    <form className="identity-form" action={submit}>
      <fieldset disabled={pending}>
        <div className="identity-input">
          <label htmlFor={fieldId + "-date"}>{t("date")}</label>
          <input id={fieldId + "-date"} type="date" name="signedOn" value={signedOn}
            onChange={event => setSignedOn(event.target.value)} required />
        </div>
        <div className="identity-input">
          <label htmlFor={fieldId + "-explanation"}>{t("explanation")}</label>
          <textarea id={fieldId + "-explanation"} name="explanation" rows={3}
            value={explanation} onChange={event => setExplanation(event.target.value)}
            maxLength={noteLength} required />
        </div>
        {message && <p className="identity-error" role="alert">{message}</p>}
        <Button type="submit">{t(pending ? "saving" : "save")}</Button>
      </fieldset>
    </form>
  </details>
}
