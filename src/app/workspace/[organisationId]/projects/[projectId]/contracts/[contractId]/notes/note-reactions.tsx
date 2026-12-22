// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState } from "react"
import { useFormatter, useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { noteReactions } from "@/lib/clause-notes"
import type { ClauseReaction } from "@/server/clause-reactions"

export function NoteReactions({ reactions, action }: {
  reactions: ClauseReaction[]
  action?: (_previous: string | null, form: FormData) => Promise<string | null>
}) {
  const t = useTranslations("clauseNotes.reactions")
  const format = useFormatter()
  const [message, submit, pending] = useActionState(action ?? (async () => null), null)
  return <div className="note-reactions">
    {action && <form action={submit} aria-label={t("form")}>
      {noteReactions.map(kind => {
        const matching = reactions.filter(item => item.kind === kind)
        const mine = matching.some(item => item.mine)
        return <Button key={kind} name="reaction" value={kind + ":" + String(!mine)} type="submit"
          variant={mine ? "secondary" : "outline"} size="sm" aria-pressed={mine} disabled={pending}>
          {t(`kinds.${kind}`)}{matching.length ? " · " + matching.length : ""}
        </Button>
      })}
    </form>}
    {reactions.length > 0 && <details>
      <summary>{action ? t("details") : t("count", { count: reactions.length })}</summary>
      <ul className="discussion-history">
        {reactions.map((entry, index) => <li key={entry.kind + ":" + entry.createdAt.toISOString() + ":" + index}>
          <span>{entry.author} · {t(`kinds.${entry.kind}`)} · </span>
          <time dateTime={entry.createdAt.toISOString()}>{format.dateTime(entry.createdAt, { dateStyle: "medium", timeStyle: "short" })} UTC</time>
        </li>)}
      </ul>
    </details>}
    {message && <p className="identity-error" role="alert">{message}</p>}
  </div>
}
