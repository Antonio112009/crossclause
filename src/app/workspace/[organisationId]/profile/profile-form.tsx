// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useState, type ChangeEvent } from "react"
import { Button } from "@/components/ui/button"
import { companyProfileFields, isUkCompanyCountry, type CompanyProfileDetails } from "@/lib/company-profile"
import type { CompaniesHouseLookup } from "@/server/companies-house"
import { CompaniesHouseLookupForm } from "./companies-house-lookup"

export function ProfileForm({ action, initial, lookup, taxLabels, vatHints }: {
  action: (_previous: string | null, form: FormData) => Promise<string | null>
  initial: CompanyProfileDetails | null
  taxLabels: Pick<CompanyProfileDetails, "taxIdentifier" | "vatNumber">
  vatHints: { uk: string; other: string }
  lookup?: (_previous: CompaniesHouseLookup, form: FormData) => Promise<CompaniesHouseLookup>
}) {
  const [message, submit, pending] = useActionState(action, null)
  const [fields, setFields] = useState<Partial<CompanyProfileDetails>>(initial ?? {})

  return <>
    {lookup && <CompaniesHouseLookupForm action={lookup} initialNumber={fields.registrationNumber ?? ""} disabled={pending}
      useDetails={details => setFields(current => ({ ...current, ...details }))} />}
    <form className="identity-form" action={submit}>
      {companyProfileFields.map(field => {
        const { name, label, limit } = field
        const input = {
          id: name, name, maxLength: limit, value: fields[name] ?? "",
          onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
            const value = event.target.value
            setFields(current => ({ ...current, [name]: value }))
          },
        }
        const fieldLabel = name === "taxIdentifier" || name === "vatNumber" ? taxLabels[name] : label
        return <div key={name} className="identity-input">
          <label htmlFor={name}>{fieldLabel}</label>
          {"multiline" in field ? <textarea {...input} rows={4} /> : <input {...input}
            aria-describedby={name === "vatNumber" ? "company-vat-hint" : undefined}
            spellCheck={name === "vatNumber" ? false : undefined} />}
          {name === "vatNumber" && <span id="company-vat-hint" className="font-normal text-[color:var(--soft)]">
            {isUkCompanyCountry(fields.registrationCountry ?? "") ? vatHints.uk : vatHints.other}
          </span>}
        </div>
      })}
      <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save company profile"}</Button>
      {message && <p className="identity-error" role="alert">{message}</p>}
    </form>
  </>
}
