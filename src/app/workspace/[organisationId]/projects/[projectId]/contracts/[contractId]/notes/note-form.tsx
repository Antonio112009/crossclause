// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useState } from "react"
import { noteLength, noteReasons, type NoteReason } from "@/lib/clause-notes"
import { Button } from "@/components/ui/button"

export function NoteForm({ action, clauses, selected, wording, followUp }: {
  action: (_previous: string | null, form: FormData) => Promise<string | null>
  clauses: { id: string; label: string }[]
  selected?: string
  wording?: string
  followUp?: string
}) {
  const [message, submit, pending] = useActionState(action, null)
  const [clause, setClause] = useState(selected ?? clauses[0]?.id ?? "")
  const [reason, setReason] = useState<NoteReason>(followUp ? "investigate" : "note")
  const [body, setBody] = useState(followUp ?? "")

  return <form className="identity-form clause-note-form" action={submit}>
    {wording && <blockquote className="clause-note-body" aria-label="Saved wording">{wording}</blockquote>}
    <div className="clause-note-fields">
      {wording ? <div className="identity-input">
        <p>{clauses[0]?.label}</p>
        <input type="hidden" name="clause" value={clause} />
      </div> : <div className="identity-input">
        <label htmlFor="note-clause">Clause</label>
        <select id="note-clause" name="clause" value={clause} onChange={event => setClause(event.target.value)} required>
          {clauses.map(clause => <option value={clause.id} key={clause.id}>{clause.label}</option>)}
        </select>
      </div>}
      <div className="identity-input">
        <label htmlFor="note-reason">Reason</label>
        <select id="note-reason" name="reason" value={reason} onChange={event => setReason(event.target.value as NoteReason)} required>
          {Object.entries(noteReasons).map(([id, label]) => <option value={id} key={id}>{label}</option>)}
        </select>
      </div>
    </div>
    <div className="identity-input">
      <label htmlFor="note-body">Internal note</label>
      <textarea id="note-body" name="body" rows={3} value={body} onChange={event => setBody(event.target.value)} maxLength={noteLength} required />
    </div>
    <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Add note"}</Button>
    {message && <p className="identity-error" role="alert">{message}</p>}
  </form>
}
