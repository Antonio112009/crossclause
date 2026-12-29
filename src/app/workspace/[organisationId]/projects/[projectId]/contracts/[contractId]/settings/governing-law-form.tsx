// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useTranslations } from "next-intl"
import { useActionState, useState } from "react"
import { GoverningLawFields } from "@/components/governing-law-fields"
import { Button } from "@/components/ui/button"
import type { GoverningLaw } from "@/lib/governing-law"

export function GoverningLawForm({ law, action }: {
  law: GoverningLaw | null
  action: (_previous: string | null, form: FormData) => Promise<string | null>
}) {
  const t = useTranslations("contractSettings")
  const [message, submit, pending] = useActionState(action, null)
  const [value, setValue] = useState<string>(law?.code ?? "")
  const [customName, setCustomName] = useState(law?.customName ?? "")
  return <form className="identity-form draft-creation-form" action={submit}>
    <fieldset disabled={pending}>
      <GoverningLawFields value={value} customName={customName} onChange={setValue} onCustomChange={setCustomName} />
      {message && <p className="identity-error" role="alert">{message}</p>}
      <Button type="submit">{t(pending ? "saving" : "saveLaw")}</Button>
    </fieldset>
  </form>
}
