// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState } from "react"
import { Button } from "@/components/ui/button"
import { noteReactions, type NoteReaction } from "@/lib/clause-notes"
import type { ClauseReaction } from "@/server/clause-reactions"

const utcDate = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })
const reactionKinds = Object.keys(noteReactions) as NoteReaction[]

export function NoteReactions({ reactions, action }: {
  reactions: ClauseReaction[]
  action?: (_previous: string | null, form: FormData) => Promise<string | null>
}) {
  const [message, submit, pending] = useActionState(action ?? (async () => null), null)
  return <div className="note-reactions">
    {action && <form action={submit} aria-label="React to note">
      {reactionKinds.map(kind => {
        const matching = reactions.filter(item => item.kind === kind)
        const mine = matching.some(item => item.mine)
        return <Button key={kind} name="reaction" value={kind + ":" + String(!mine)} type="submit"
          variant={mine ? "secondary" : "outline"} size="sm" aria-pressed={mine} disabled={pending}>
          {noteReactions[kind]}{matching.length ? " · " + matching.length : ""}
        </Button>
      })}
    </form>}
    {reactions.length > 0 && <details>
      <summary>{action ? "Reaction details" : reactions.length + (reactions.length === 1 ? " reaction" : " reactions")}</summary>
      <ul className="discussion-history">
        {reactions.map((entry, index) => <li key={entry.kind + ":" + entry.createdAt.toISOString() + ":" + index}>
          <span>{entry.author} · {noteReactions[entry.kind]} · </span>
          <time dateTime={entry.createdAt.toISOString()}>{utcDate.format(entry.createdAt)} UTC</time>
        </li>)}
      </ul>
    </details>}
    {message && <p className="identity-error" role="alert">{message}</p>}
  </div>
}
