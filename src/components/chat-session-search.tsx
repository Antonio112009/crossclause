// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useMemo, useState, type RefObject } from "react"
import { ChevronDown, ChevronUp, X } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import type { ChatMessage, ChatPassage } from "@/lib/document-conversation"

function normalise(value: string) {
  return value.trim().toLowerCase().replace(/\s+/g, " ")
}

function sourceFilter(query: string) {
  const term = normalise(query)
  const clause = /^(?:(?:clause|пункт)\s*(?:[#№§]\s*)?|[#№§]\s*)(\d+(?:\.\d+)*)$/.exec(term)?.[1]
  return (source: ChatPassage, caption: string) => {
    if (clause) {
      const printed = /^(?:§\s*)?(\d+(?:\.\d+)*)(?:\.\s|$)/.exec(source.label)?.[1]
      return printed === clause
    }
    // A digit at either end of a pasted caption belongs to a complete
    // number. Revision 2 must not find 20, nor 1. Fees find 11. Fees.
    const text = normalise(caption)
    for (let at = text.indexOf(term); at !== -1; at = text.indexOf(term, at + 1)) {
      if (/^\d/.test(term) && at > 0 && /[\d.]/.test(text[at - 1])) continue
      if (/\d$/.test(term) && /^\.?\d/.test(text.slice(at + term.length))) continue
      return true
    }
    return false
  }
}

// The same saved caption drives search and display. Never resolve a source
// against today's agreement or index any other properties of an attachment.
export function useChatCitations(messages: ChatMessage[] | undefined, query: string) {
  const t = useTranslations("documentChat")
  const labels = useMemo(() => {
    const result = new Map<ChatPassage, string>()
    for (const message of messages ?? []) {
      message.passages?.forEach((source, index) => {
        const quote = source.range ? t("quoteNumber", { number: index + 1 }) + " · " : ""
        result.set(source, quote + source.label + " · " + t("revision", { revision: source.revision }))
      })
    }
    return result
  }, [messages, t])
  const hits = useMemo(() => {
    const result = new Set<ChatPassage>()
    if (!query.trim()) return result
    const matches = sourceFilter(query)
    for (const [source, caption] of labels) if (matches(source, caption)) result.add(source)
    return result
  }, [labels, query])
  return { labels, hits }
}

export function ChatSessionSearch({ query, change, close, count, input, transcript }: {
  query: string
  change: (value: string) => void
  close: () => void
  count: number
  input: RefObject<HTMLInputElement | null>
  transcript: RefObject<HTMLOListElement | null>
}) {
  const t = useTranslations("documentChat")
  const [position, setPosition] = useState<number>()
  function move(step: 1 | -1) {
    const list = transcript.current
    if (!list) return
    // A grouped review displays its steps together in reading order.
    const links = Array.from(list.querySelectorAll<HTMLButtonElement>("button[data-search-citation]"))
    if (!links.length) return
    const start = position ?? (step < 0 ? 0 : -1)
    const index = (start + step + links.length) % links.length
    const next = links[index]
    const section = next.closest<HTMLDetailsElement>("details[data-plan-result]")
    if (section) section.open = true
    setPosition(index)
    next.focus({ preventScroll: true })
    const target = next.getBoundingClientRect()
    const bounds = list.getBoundingClientRect()
    if (target.top < bounds.top + 6 || target.bottom > bounds.bottom - 6) {
      list.scrollTop += target.top - bounds.top - (bounds.height - target.height) / 2
    }
  }
  return <>
    <div className="chat-session-search">
      <input type="search" autoFocus ref={input} placeholder={t("findMessage")} aria-label={t("search")}
        value={query} onKeyDown={event => {
          if (event.nativeEvent.isComposing) return
          if (event.key === "Escape") {
            event.preventDefault()
            event.stopPropagation()
            close()
          } else if (event.key === "Enter" && count && !event.altKey && !event.metaKey && !event.ctrlKey) {
            event.preventDefault()
            if (!event.repeat) move(event.shiftKey ? -1 : 1)
          }
        }} onChange={event => {
          setPosition(undefined)
          change(event.target.value)
        }} />
      <Button type="button" size="icon-sm" variant="ghost" aria-label={t("closeSearch")} onClick={close}>
        <X aria-hidden="true" />
      </Button>
    </div>
    {count > 0 && <div className="chat-session-search">
      <span className="document-chat-speaker flex-1" role="status">{position === undefined || position >= count ?
        t("matchingSources", { count }) : t("sourcePosition", { position: position + 1, count })}</span>
      <Button type="button" size="icon-sm" variant="ghost" aria-label={t("previousSource")}
        title={t("previousSource") + " (Shift+Enter)"} onClick={() => move(-1)}>
        <ChevronUp aria-hidden="true" />
      </Button>
      <Button type="button" size="icon-sm" variant="ghost" aria-label={t("nextSource")}
        title={t("nextSource") + " (Enter)"} onClick={() => move(1)}>
        <ChevronDown aria-hidden="true" />
      </Button>
    </div>}
  </>
}
