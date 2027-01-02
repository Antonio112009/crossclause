// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from "react"
import { Popover } from "@base-ui/react/popover"
import { ArrowLeft, Search, X } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import type { ChatRecordChoice, LoadChatRecords } from "@/lib/chat-activity"
import { navigatePicker } from "./chat-picker-navigation"

export function ChatRecordPicker<Result extends object>({ conversation, revision, load, back, section, reload, children }: {
  conversation: string
  revision: number
  load: LoadChatRecords<Result>
  back: () => void
  section: "rules" | "facts"
  reload: string
  children: (response: Result, query: string, select: (choice: ChatRecordChoice) => void,
    results: RefObject<HTMLDivElement | null>) => ReactNode
}) {
  const t = useTranslations(`documentChat.${section}`)
  const picker = useTranslations("documentChat.picker")
  const search = useRef<HTMLInputElement>(null)
  const results = useRef<HTMLDivElement>(null)
  const previous = useRef<HTMLButtonElement>(null)
  const close = useRef<HTMLButtonElement>(null)
  const [query, setQuery] = useState("")
  const [request, setRequest] = useState<{ choice?: ChatRecordChoice }>({})
  const [result, setResult] = useState<Result | null>()

  function select(choice?: ChatRecordChoice) {
    setResult(undefined)
    setRequest({ choice })
  }
  useLayoutEffect(() => {
    (search.current ?? previous.current)?.focus()
    if (results.current) results.current.scrollTop = 0
  }, [request])
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    const anchor = { conversation, revision }
    load(request.choice ? { ...anchor, ...request.choice } : anchor, signal).then(response => {
      if (!signal.aborted) setResult(response)
    }).catch(() => {
      if (!signal.aborted) setResult(null)
    })
    return () => controller.abort()
  }, [conversation, revision, load, request])

  return <div className="chat-picker-body" onKeyDown={event => navigatePicker(event, search, results, close)}>
    <div>
      <div className="chat-tool-search">
        <Button type="button" ref={previous} size="sm" variant="ghost" className="justify-self-start"
          onClick={() => request.choice ? select() : back()}>
          <ArrowLeft data-icon="inline-start" aria-hidden="true" />{t(request.choice ? "list" : "back")}
        </Button>
        <Popover.Close ref={close} aria-label={picker("close")} render={<Button type="button" size="icon-sm" variant="ghost" />}>
          <X aria-hidden="true" />
        </Popover.Close>
      </div>
      {!request.choice && <div className="chat-tool-search">
        <Search aria-hidden="true" size={16} />
        <input type="search" ref={search} aria-label={t("find")} placeholder={t("find")} value={query}
          autoComplete="off" spellCheck={false} onChange={event => {
            setQuery(event.currentTarget.value)
            if (results.current) results.current.scrollTop = 0
          }} />
      </div>}
    </div>
    {result === undefined ? <p role="status" className="p-3">{t("loading")}</p> :
      result === null ? <div className="chat-picker-preview">
        <p role="alert">{t("error")}</p>
        <Button type="button" size="sm" variant="outline" onClick={() => select()}>{reload}</Button>
      </div> : children(result, query, select, results)}
  </div>
}
