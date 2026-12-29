// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useTranslations } from "next-intl"
import { useActionState, useState } from "react"
import { Button } from "@/components/ui/button"
import { companyProfileFields, type CompanyProfileDetails } from "@/lib/company-profile"
import type { CompaniesHouseLookup } from "@/server/companies-house"

export function CompaniesHouseLookupForm({ action, initialNumber, disabled, useDetails }: {
  action: (_previous: CompaniesHouseLookup, form: FormData) => Promise<CompaniesHouseLookup>
  initialNumber: string
  disabled: boolean
  useDetails: (fields: Partial<CompanyProfileDetails>) => void
}) {
  const t = useTranslations("companyProfile")
  const [number, setNumber] = useState(initialNumber)
  const [result, submit, pending] = useActionState(action, { match: null })
  const [applied, setApplied] = useState(false)
  const match = result.match?.fields.registrationNumber === number.trim().toUpperCase() ? result.match : null

  return <section className="workspace-projects" aria-labelledby="companies-house-heading">
    <h2 id="companies-house-heading">{t("lookup.heading")}</h2>
    <form className="identity-form" action={submit}>
      <fieldset disabled={disabled || pending}>
        <div className="identity-input">
          <label htmlFor="companies-house-number">{t("lookup.number")}</label>
          <input id="companies-house-number" name="registrationNumber" value={number}
            onChange={event => { setNumber(event.target.value); setApplied(false) }}
            maxLength={8} spellCheck={false} autoComplete="off" required />
        </div>
        <Button type="submit" variant="outline" onClick={() => setApplied(false)}>{t(pending ? "lookup.pending" : "lookup.submit")}</Button>
      </fieldset>
    </form>
    {result.error && !pending && <p className="identity-error" role="alert">{t(`lookup.errors.${result.error}`)}</p>}
    {match && !pending && <div className="mt-4">
      <dl className="organisation-title">
        {companyProfileFields.map(({ name }) => {
          const value = (match.fields as Partial<CompanyProfileDetails>)[name]
          return value ? <div key={name}><dt>{t(`fields.${name}`)}</dt><dd className="whitespace-pre-line">{value}</dd></div> : null
        })}
        {match.status && <div><dt>{t("lookup.status")}</dt><dd>{match.status}</dd></div>}
      </dl>
      <Button className="mt-3" type="button" variant="outline" disabled={disabled} onClick={() => {
        useDetails(match.fields)
        setApplied(true)
      }}>{t("lookup.apply")}</Button>
      {applied && <p role="status">{t("lookup.applied")}</p>}
    </div>}
  </section>
}
