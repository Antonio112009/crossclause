// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useState } from "react"
import { Button } from "@/components/ui/button"
import { noteLength } from "@/lib/clause-notes"

type DiscussionAction = (previous: string | null, form: FormData) => Promise<string | null>

export function DiscussionForm({ noteId, resolved, reply, changeState }: {
  noteId: string
  resolved: boolean
  reply: DiscussionAction
  changeState: DiscussionAction
}) {
  const [replyError, sendReply, sending] = useActionState(reply, null)
  const [stateError, updateState, updating] = useActionState(changeState, null)
  const [body, setBody] = useState("")
  const field = `reply-${noteId}`

  return <div className="discussion-actions">
    <details>
      <summary>Reply</summary>
      <form className="discussion-reply" action={sendReply}>
        <div className="identity-input">
          <label htmlFor={field}>Reply</label>
          <textarea id={field} name="body" rows={2} value={body} onChange={event => setBody(event.target.value)}
            required maxLength={noteLength} />
        </div>
        <Button type="submit" size="sm" disabled={sending || updating}>{sending ? "Posting…" : "Post reply"}</Button>
        {replyError && <p className="identity-error" role="alert">{replyError}</p>}
      </form>
    </details>
    <form action={updateState}>
      <Button type="submit" variant="outline" size="sm" disabled={sending || updating}>
        {updating ? "Saving…" : resolved ? "Reopen discussion" : "Resolve discussion"}
      </Button>
      {stateError && <p className="identity-error" role="alert">{stateError}</p>}
    </form>
  </div>
}
