// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState } from "react"
import { Button } from "@/components/ui/button"
import type { ReviewDates } from "@/lib/review-dates"

export function ReviewDatesForm({ dates, action }: {
  dates: ReviewDates
  action: (_previous: string | null, form: FormData) => Promise<string | null>
}) {
  const [message, submit, pending] = useActionState(action, null)
  return <form className="identity-form mt-4" action={submit}>
    <fieldset className="space-y-3" disabled={pending}>
      <div className="identity-input">
        <label htmlFor="review-execution-date">Intended execution date</label>
        <input id="review-execution-date" name="execution" type="date" defaultValue={dates.execution ?? ""}
          min="0001-01-01" max="9999-12-31" />
      </div>
      <div className="identity-input">
        <label htmlFor="review-assessment-date">Assessment date</label>
        <input id="review-assessment-date" name="assessment" type="date" defaultValue={dates.assessment ?? ""}
          min="0001-01-01" max="9999-12-31" />
      </div>
      <Button type="submit">{pending ? "Saving…" : "Save review dates"}</Button>
      {message && <p className="identity-error" role="alert">{message}</p>}
    </fieldset>
  </form>
}
