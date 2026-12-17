// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useId, useState } from "react"
import { Button } from "@/components/ui/button"
import { interfaceLocales } from "@/i18n/locales"
import { saveInterfaceLanguage } from "./actions"

export function InterfaceLanguageForm({ locale, label, apply, saving }: {
  locale: string; label: string; apply: string; saving: string
}) {
  const id = useId()
  const [selection, setSelection] = useState(locale)
  const [error, submit, pending] = useActionState(saveInterfaceLanguage, null)

  return <form className="identity-input" action={submit}>
    <label htmlFor={id}>{label}</label>
    <div className="flex flex-wrap gap-2">
      <select id={id} name="locale" value={selection} onChange={event => setSelection(event.target.value)} disabled={pending}>
        {Object.entries(interfaceLocales).map(([code, name]) => <option key={code} value={code} lang={code}>{name}</option>)}
      </select>
      <Button variant="outline" type="submit" disabled={pending || selection === locale}>{pending ? saving : apply}</Button>
    </div>
    {error && <p className="identity-error" role="alert">{error}</p>}
  </form>
}
