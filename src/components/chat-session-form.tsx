// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useLayoutEffect, useRef, useState } from "react"
import { useTranslations } from "next-intl"
import { MessageSquarePlus } from "lucide-react"
import { Button } from "./ui/button"
import { savedQuote } from "@/lib/chat-quotes"
import type { Conversation } from "@/lib/document-conversation"
import type { OrderedDraft } from "@/lib/contract"
import type { DocumentChatSource } from "./document-chat"
import type { QuoteSet } from "./chat-quotes"

export function ChatSessionForm({ source, quote, saved, draft, revision, cancel, created }: {
  source: DocumentChatSource
  quote?: QuoteSet
  saved: boolean
  draft: OrderedDraft
  revision: number
  cancel: () => void
  created: (conversation: Conversation) => void
}) {
  const t = useTranslations("documentChat")
  const [name, setName] = useState("")
  const [pending, setPending] = useState(false)
  const [failed, setFailed] = useState(false)
  const request = useRef<AbortController>(null)
  const attempt = useRef<{ id: string; title: string }>(null)
  const entry = quote?.items[0]
  const stale = !!quote && (!saved || quote.revision !== revision || !entry || savedQuote(draft, entry) !== entry.text)
  const title = name.trim()
  useLayoutEffect(() => () => request.current?.abort(), [source, stale])

  async function start() {
    if (request.current || stale || !title) return
    // A failed response may follow a successful insert. Reuse the server's
    // idempotent key for an explicit retry, never deriving a title from wording.
    if (attempt.current?.title !== title) attempt.current = { id: crypto.randomUUID(), title }
    const { id } = attempt.current
    const controller = new AbortController()
    request.current = controller
    setFailed(false)
    setPending(true)
    try {
      const session = await source.start(id, title, controller.signal)
      if (controller.signal.aborted) return
      if (session.id !== id || session.name !== title || session.isDefault) throw Error("unexpected_conversation")
      created(session)
    } catch {
      if (!controller.signal.aborted) setFailed(true)
    } finally {
      request.current = null
      setPending(false)
    }
  }

  return <form className="chat-session-form grid min-w-0 gap-4 p-4" aria-label={t("newSession")}
    onSubmit={event => { event.preventDefault(); void start() }}
    onKeyDown={event => {
      if (event.key !== "Escape" || event.nativeEvent.isComposing) return
      event.preventDefault()
      event.stopPropagation()
      if (!pending) cancel()
    }}>
    <h3 className="flex items-center gap-2 text-base font-semibold">
      <MessageSquarePlus aria-hidden="true" className="size-4 text-primary" />{t("newSession")}
    </h3>
    {quote && entry && <div className="grid min-w-0 gap-2">
      <div className="min-w-0 rounded-lg bg-(--selection) p-3">
        <p className="mb-1 text-xs font-semibold text-primary">{entry.label} · {t("revision", { revision: quote.revision })}</p>
        <blockquote className="max-h-40 overflow-auto whitespace-pre-wrap wrap-anywhere">{entry.text}</blockquote>
      </div>
      {stale ? <p className="identity-error" role="alert">{t("startStale")}</p> :
        <p className="document-chat-speaker">{t("startLocal")}</p>}
    </div>}
    <label className="grid min-w-0 gap-1 font-medium">{t("sessionName")}
      <input name="name" required maxLength={100} autoFocus disabled={pending} value={name}
        onChange={event => { setName(event.target.value); setFailed(false) }} />
    </label>
    {!stale && failed && <p className="identity-error" role="alert">{t("startFailed")}</p>}
    <div className="flex flex-wrap justify-end gap-2">
      <Button type="button" size="sm" variant="outline" disabled={pending} onClick={cancel}>{t("cancelStart")}</Button>
      <Button type="submit" size="sm" disabled={pending || stale || !title}>{t(pending ? "working" : "createSession")}</Button>
    </div>
  </form>
}
