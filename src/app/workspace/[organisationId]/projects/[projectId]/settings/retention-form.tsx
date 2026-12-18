// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useState } from "react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { projectRetentionFields, projectRetentionMaxDays, type ProjectRetentionPeriods } from "@/lib/project-retention"

export function ProjectRetentionForm({ action, periods }: {
  action: (_previous: string | null, form: FormData) => Promise<string | null>
  periods: ProjectRetentionPeriods
}) {
  const t = useTranslations("projectRetention")
  const [message, submit, pending] = useActionState(action, null)
  const [values, setValues] = useState({
    archiveDays: String(periods.archiveDays ?? ""),
    discussionDays: String(periods.discussionDays ?? ""),
    checkDays: String(periods.checkDays ?? ""),
  })

  return <form className="identity-form" action={submit}>
    <fieldset disabled={pending}>
      <div className="grid gap-3 sm:grid-cols-3">
        {projectRetentionFields.map(field => <div key={field} className="identity-input">
          <label htmlFor={`retention-${field}`}>{t(field)}</label>
          <input id={`retention-${field}`} name={field} type="number" inputMode="numeric"
            min={1} max={projectRetentionMaxDays} step={1} value={values[field]} aria-describedby="project-retention-help"
            onChange={event => {
              const value = event.currentTarget.value
              setValues(previous => ({ ...previous, [field]: value }))
            }} />
        </div>)}
      </div>
      {message && <p className="identity-error" role="alert">{message}</p>}
      <Button type="submit" variant="outline"
        disabled={projectRetentionFields.every(field => values[field] === String(periods[field] ?? ""))}>
        {t(pending ? "saving" : "save")}
      </Button>
    </fieldset>
  </form>
}
