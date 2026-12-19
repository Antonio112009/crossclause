// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useId, useState } from "react"
import { Button } from "@/components/ui/button"
import type { DiscussionColleague } from "@/server/contract-notes"

export function FindingAssignmentForm({ assignees, assigneeId, labels, action }: {
  assignees: DiscussionColleague[]
  assigneeId: string | null
  labels: { change: string; label: string; save: string; unassigned: string; removed: string }
  action: (_previous: string | null, form: FormData) => Promise<string | null>
}) {
  const field = useId()
  const [message, submit, pending] = useActionState(action, null)
  const [selection, setSelection] = useState(assigneeId ?? "")
  const previousUnavailable = assigneeId !== null && !assignees.some(assignee => assignee.id === assigneeId)
  return <details className="snapshot-signing-form">
    <summary>{labels.change}</summary>
    <form className="identity-form" action={submit}>
      <fieldset disabled={pending}>
        <div className="identity-input">
          <label htmlFor={field}>{labels.label}</label>
          <select id={field} name="assignee" value={selection} onChange={event => setSelection(event.target.value)}>
            <option value="">{labels.unassigned}</option>
            {previousUnavailable && <option value={assigneeId} disabled>{labels.removed}</option>}
            {assignees.map(assignee => <option key={assignee.id} value={assignee.id}>{assignee.name}</option>)}
          </select>
        </div>
        {message && <p className="identity-error" role="alert">{message}</p>}
        <Button type="submit" disabled={selection === (assigneeId ?? "")}>{labels.save}</Button>
      </fieldset>
    </form>
  </details>
}
