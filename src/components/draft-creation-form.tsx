// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useTranslations } from "next-intl"
import { useActionState, useId, useState } from "react"
import { Button } from "@/components/ui/button"
import { GoverningLawFields } from "@/components/governing-law-fields"
import { governingLawName, parseGoverningLaw } from "@/lib/governing-law"

export function DraftCreationForm({ action, createLabel, nameLimit, starterLaw }: {
  action: (_previous: string | null, form: FormData) => Promise<string | null>
  createLabel: string
  nameLimit: number
  starterLaw?: { code: string; name: string }
}) {
  const t = useTranslations("project")
  const text = useTranslations("governingLawFields")
  const [message, submit, pending] = useActionState(action, null)
  const [title, setTitle] = useState("")
  const [law, setLaw] = useState("")
  const [customName, setCustomName] = useState("")
  const field = useId()
  const selected = parseGoverningLaw(law, customName)
  const selectedName = governingLawName(selected ?? null)
  const mismatch = starterLaw && selected && selected.code !== starterLaw.code && selectedName !== starterLaw.name

  return <form className="identity-form draft-creation-form" action={submit}>
    <fieldset disabled={pending}>
      <div className="identity-input">
        <label htmlFor={field + "-title"}>{t("contractTitle")}</label>
        <input id={field + "-title"} name="name" value={title} onChange={event => setTitle(event.target.value)}
          required maxLength={nameLimit} />
      </div>
      <GoverningLawFields value={law} customName={customName} onChange={setLaw} onCustomChange={setCustomName} />
      {mismatch && <p className="draft-law-mismatch" role="status">
        {text("starterMismatch", { starter: starterLaw.name, selected: selectedName ?? "" })}
      </p>}
      {message && <p className="identity-error" role="alert">{message}</p>}
      <Button type="submit">{pending ? t("creating") : createLabel}</Button>
    </fieldset>
  </form>
}
