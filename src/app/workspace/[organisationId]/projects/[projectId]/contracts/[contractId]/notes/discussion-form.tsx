// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useState } from "react"
import { Button } from "@/components/ui/button"
import { noteLength } from "@/lib/clause-notes"
import type { DiscussionColleague } from "@/server/contract-notes"

type DiscussionAction = (previous: string | null, form: FormData) => Promise<string | null>

export function DiscussionForm({ noteId, resolved, reply, changeState, colleagues, assignee, assignable, assign }: {
  noteId: string
  resolved: boolean
  reply: DiscussionAction
  changeState: DiscussionAction
  colleagues: DiscussionColleague[]
  assignee: DiscussionColleague | null
  assignable: DiscussionColleague[]
  assign: DiscussionAction
}) {
  const [replyError, sendReply, sending] = useActionState(reply, null)
  const [stateError, updateState, updating] = useActionState(changeState, null)
  const [assignmentError, saveAssignment, assigning] = useActionState(assign, null)
  const [body, setBody] = useState("")
  const field = `reply-${noteId}`
  const assignmentField = `assignee-${noteId}`
  const busy = sending || updating || assigning
  const currentOutsideProject = assignee && !assignable.some(person => person.id === assignee.id)

  return <div className="discussion-actions">
    <details>
      <summary>Reply</summary>
      <form className="discussion-reply" action={sendReply}>
        <div className="identity-input">
          <label htmlFor={field}>Reply</label>
          <textarea id={field} name="body" rows={2} value={body} onChange={event => setBody(event.target.value)}
            required maxLength={noteLength} />
        </div>
        {colleagues.length > 0 && <div className="identity-input">
          <label htmlFor={field + "-mention"}>Mention a colleague</label>
          <select id={field + "-mention"} name="mention">
            <option value="">Choose a colleague</option>
            {colleagues.map(({ id, name }) => <option key={id} value={id}>@{name}</option>)}
          </select>
        </div>}
        <Button type="submit" size="sm" disabled={busy}>{sending ? "Posting…" : "Post reply"}</Button>
        {replyError && <p className="identity-error" role="alert">{replyError}</p>}
      </form>
    </details>
    <form action={updateState}>
      <Button type="submit" variant="outline" size="sm" disabled={busy}>
        {updating ? "Saving…" : resolved ? "Reopen discussion" : "Resolve discussion"}
      </Button>
      {stateError && <p className="identity-error" role="alert">{stateError}</p>}
    </form>
    <details>
      <summary>Assign discussion</summary>
      <form className="discussion-reply" action={saveAssignment}>
        <div className="identity-input">
          <label htmlFor={assignmentField}>Assignee</label>
          <select id={assignmentField} name="assignee" defaultValue={assignee?.id ?? ""}>
            <option value="">Unassigned</option>
            {currentOutsideProject && <option value={assignee.id} disabled>{assignee.name} · Access ended</option>}
            {assignable.map(person => <option key={person.id} value={person.id}>{person.name}</option>)}
          </select>
        </div>
        <Button type="submit" size="sm" disabled={busy}>{assigning ? "Saving…" : "Save assignee"}</Button>
        {assignmentError && <p className="identity-error" role="alert">{assignmentError}</p>}
      </form>
    </details>
  </div>
}
