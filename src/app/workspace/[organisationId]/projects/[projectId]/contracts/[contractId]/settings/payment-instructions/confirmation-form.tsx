// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState } from "react"
import { Button } from "@/components/ui/button"

type InclusionFailure = "unavailable" | "changed"

export function ConfirmBankDetailsForm({ action, clauses, choiceLabel, confirmation, submitLabel, errors, route, reopen }: {
  action: (_previous: InclusionFailure | null, form: FormData) => Promise<InclusionFailure | null>
  clauses: { id: string; label: string }[]
  choiceLabel: string
  confirmation: string
  submitLabel: string
  errors: Record<InclusionFailure, string>
  route: string
  reopen: string
}) {
  const [problem, submit, pending] = useActionState(action, null)

  return <form className="identity-form mt-3 max-w-lg" action={submit}>
    <div className="identity-input">
      <label htmlFor="bank-details-clause">{choiceLabel}</label>
      <select id="bank-details-clause" name="clause" defaultValue="" required>
        <option value="" disabled>{choiceLabel}</option>
        {clauses.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
      </select>
    </div>
    <label className="flex items-start gap-2 text-sm"><input type="checkbox" name="confirm" value="yes" required />{confirmation}</label>
    {problem && <p role="alert" className="identity-error">{errors[problem]}{" "}
      <a href={route} className="stored-project-link">{reopen}</a>
    </p>}
    <Button type="submit" disabled={pending || problem === "changed"}>{submitLabel}</Button>
  </form>
}
