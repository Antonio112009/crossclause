// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useState, type ChangeEvent } from "react"
import { Button } from "@/components/ui/button"
import { companyProfileFields, type CompanyProfileDetails } from "@/lib/company-profile"

export function ProfileForm({ action, initial }: {
  action: (_previous: string | null, form: FormData) => Promise<string | null>
  initial: CompanyProfileDetails | null
}) {
  const [message, submit, pending] = useActionState(action, null)
  const [fields, setFields] = useState<Partial<CompanyProfileDetails>>(initial ?? {})

  return <form className="identity-form" action={submit}>
    {companyProfileFields.map(({ name, label, limit }) => {
      const input = {
        id: name, name, maxLength: limit, value: fields[name] ?? "",
        onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
          const value = event.target.value
          setFields(current => ({ ...current, [name]: value }))
        },
      }
      return <div key={name} className="identity-input">
        <label htmlFor={name}>{label}</label>
        {name === "registeredAddress" ? <textarea {...input} rows={4} /> : <input {...input} />}
      </div>
    })}
    <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save company profile"}</Button>
    {message && <p className="identity-error" role="alert">{message}</p>}
  </form>
}
