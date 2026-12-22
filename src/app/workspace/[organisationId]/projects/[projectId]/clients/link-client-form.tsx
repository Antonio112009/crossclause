// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useTranslations } from "next-intl"
import { useActionState, useId } from "react"
import { Button } from "@/components/ui/button"

export function LinkClientForm({ options, action }: {
  options: { id: string; name: string }[]
  action: (_previous: string | null, form: FormData) => Promise<string | null>
}) {
  const t = useTranslations("projectClients")
  const field = useId()
  const [message, submit, pending] = useActionState(action, null)
  const names = new Map<string, number>()
  for (const { name } of options) names.set(name, (names.get(name) ?? 0) + 1)

  return <form className="identity-form draft-creation-form" action={submit}>
    <fieldset disabled={pending}>
      <div className="identity-input">
        <label htmlFor={field}>{t("client")}</label>
        <select id={field} name="client" defaultValue="" required>
          <option value="" disabled>{t("choose")}</option>
          {options.map(({ id, name }) => <option key={id} value={id}>
            {(names.get(name) ?? 0) > 1 ? name + " · " + id.slice(-8) : name}
          </option>)}
        </select>
      </div>
      <Button type="submit">{t(pending ? "linking" : "link")}</Button>
    </fieldset>
    {message && <p className="identity-error" role="alert">{message}</p>}
  </form>
}
