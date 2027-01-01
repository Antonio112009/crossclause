// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEditorState, type Editor } from "@tiptap/react"
import { ArrowUpRight, CircleMinus, CirclePlus, Pin, Quote, X } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { quoteLimit, rangeKey, savedQuote, type ChatRange } from "@/lib/chat-quotes"
import { selectionForNote, type OrderedDraft } from "@/lib/contract"
import { clauseOutline } from "@/lib/clause-hierarchy"
import type { ChatPassage } from "@/lib/document-conversation"

type QuoteItem = ChatRange & { text: string; label: string; pin?: "included" | "omitted" }
export type QuoteSet = { items: QuoteItem[]; revision: number; destination: string; retainedAt?: number }

export function includedRanges(set?: QuoteSet) {
  return set?.items.filter(item => item.pin !== "omitted").map(({ clause, from, to }) => ({ clause, from, to }))
}

export function nextQuotes(set?: QuoteSet): QuoteSet | undefined {
  if (!set) return
  const items = set.items.filter(item => item.pin).map(item => ({ ...item, pin: "included" as const }))
  if (items.length) return { items, revision: set.revision, destination: set.destination }
}

export function ChatQuotes({ editor, document, revision, saved, destination, disabled, quotes, change, browse }: {
  editor: Editor | null
  document: OrderedDraft
  revision: number
  saved: boolean
  destination?: string
  disabled: boolean
  quotes?: QuoteSet
  change: (quotes?: QuoteSet) => void
  browse: (passage: ChatPassage, origin: HTMLButtonElement) => void
}) {
  const t = useTranslations("documentChat")
  const selection = useEditorState({ editor, selector: ({ editor }) => {
    if (!editor || editor.state.selection.empty) return null
    const range = selectionForNote(editor.state.selection)
    if (!range) return { range: null }
    const { from, to } = editor.state.selection
    return { range, text: editor.state.doc.textBetween(from, to) }
  } })
  const candidate = selection?.range
  const selected = candidate && saved && savedQuote(document, candidate)
  const items = quotes?.items ?? []
  const unavailable = !saved ? "quoteUnsaved" : !candidate || !selected || selected !== selection?.text ? "quoteInvalid" :
    items.some(item => rangeKey(item) === rangeKey(candidate)) ? "quoteDuplicate" : items.length >= quoteLimit ? "quoteLimit" : undefined
  const canAdd = destination && (!quotes || (quotes.revision === revision && quotes.destination === destination))
  function add() {
    if (!candidate || !selected || unavailable || !canAdd || !destination || !editor) return
    const current = selectionForNote(editor.state.selection)
    if (!current || rangeKey(current) !== rangeKey(candidate)) return
    const label = "§ " + clauseOutline(document).get(candidate.clause)!.number
    change({ revision, destination, items: [...items, { ...candidate, label, text: selected }] })
  }
  function replace(item: QuoteItem, next?: QuoteItem) {
    if (!quotes) return
    const remaining = items.flatMap(entry => entry !== item ? [entry] : next ? [next] : [])
    change(remaining.length ? { ...quotes, items: remaining } : undefined)
  }
  return <>
    {selection && canAdd && (!quotes || saved) && (unavailable ?
      <p role="status" className="document-chat-speaker">{t(unavailable)}</p> :
      <Button type="button" size="sm" variant="outline" disabled={disabled} onMouseDown={event => event.preventDefault()} onClick={add}>
        <Quote aria-hidden="true" />{t("quoteSelection")}
      </Button>)}
    {quotes && <div className="grid min-w-0 gap-1" role="group" aria-label={t("quotedWording")}>
      <p className="document-chat-speaker font-semibold" aria-live="polite">{t("quoteCount", {
        count: items.filter(item => item.pin !== "omitted").length, revision: quotes.revision,
      })}</p>
      <div className="chat-quote-set">{items.map((item, index) => {
        const { clause, from, to, label } = item
        const omitted = item.pin === "omitted"
        const number = items.slice(0, index + 1).filter(entry => (entry.pin === "omitted") === omitted).length
        const pin = t(omitted ? "unpinOmitted" : item.pin ? "unpinQuote" : "pinQuote", { number })
        const remove = t(omitted ? "removeOmitted" : "removeQuote", { number })
        const toggle = t(omitted ? "restoreQuote" : "omitQuote", { number })
        const ToggleIcon = omitted ? CirclePlus : CircleMinus
        return <div className="chat-quote" key={rangeKey(item)} data-omitted={omitted || undefined}>
          <div className="flex items-center gap-1">
            <Button type="button" variant="ghost" size="sm" className="mr-auto" disabled={disabled}
              onClick={event => browse({ clause, label, revision: quotes.revision, range: { from, to } }, event.currentTarget)}>
              {t(omitted ? "omittedNumber" : "quoteNumber", { number })} · {label}<ArrowUpRight aria-hidden="true" />
            </Button>
            {item.pin && <Button type="button" variant="ghost" size="sm" className="chat-quote-toggle"
              disabled={disabled} aria-label={toggle} title={toggle}
              onClick={() => replace(item, { ...item, pin: omitted ? "included" : "omitted" })}>
              <ToggleIcon aria-hidden="true" />
              <span>{t(omitted ? "includeNow" : "omitOnce")}</span>
            </Button>}
            <Button type="button" variant="ghost" size="icon-sm" disabled={disabled} title={pin} aria-label={pin}
              onClick={() => replace(item, omitted ? undefined : { ...item, pin: item.pin ? undefined : "included" })}>
              <Pin className={item.pin ? "fill-current" : undefined} aria-hidden="true" />
            </Button>
            <Button type="button" variant="ghost" size="icon-sm" disabled={disabled} title={remove} aria-label={remove}
              onClick={() => replace(item)}><X aria-hidden="true" /></Button>
          </div>
          <blockquote>{item.text}</blockquote>
        </div>
      })}</div>
    </div>}
  </>
}
