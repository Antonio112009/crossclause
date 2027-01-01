// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEditorState, type Editor } from "@tiptap/react"
import { useImperativeHandle, type Ref, type RefObject } from "react"
import { ArrowUpRight, CircleMinus, CirclePlus, Pin, Quote, X } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { quoteLimit, rangeKey, savedQuote, type ChatRange } from "@/lib/chat-quotes"
import { selectionForNote, type OrderedDraft } from "@/lib/contract"
import { clauseOutline } from "@/lib/clause-hierarchy"
import type { ChatPassage } from "@/lib/document-conversation"

type QuoteItem = ChatRange & { text: string; label: string; pin?: "included" | "omitted" }
export type QuoteSet = { items: QuoteItem[]; revision: number; destination: string; retainedAt?: number }
export type SelectedPassage = { range: ChatRange; text: string }
export type QuoteProblem = "quoteUnsaved" | "quoteInvalid" | "quoteDuplicate" | "quoteLimit" | "quoteConflict" |
  "quoteOmitted" | "quotePermission" | "quoteLoadFailed" | "quoteScopeConflict" | "quoteDestination"
export type SheetQuote = SelectedPassage & { revision: number; action: "quote" | "ask" | "start"; report: (problem?: QuoteProblem) => void }
export type QuoteTarget = (request: SelectedPassage & { revision: number; ask: boolean }) => HTMLTextAreaElement | QuoteProblem
export type SheetResult = ReturnType<QuoteTarget> | "start"

export function selectedPassage(editor: Editor): SelectedPassage | undefined {
  const { selection, doc } = editor.state
  const range = selectionForNote(selection)
  if (range) return { range, text: doc.textBetween(selection.from, selection.to) }
}

export function includedRanges(set?: QuoteSet) {
  return set?.items.filter(item => item.pin !== "omitted").map(({ clause, from, to }) => ({ clause, from, to }))
}

export function nextQuotes(set?: QuoteSet): QuoteSet | undefined {
  if (!set) return
  const items = set.items.filter(item => item.pin).map(item => ({ ...item, pin: "included" as const }))
  if (items.length) return { items, revision: set.revision, destination: set.destination }
}

export function ChatQuotes({ editor, document, revision, saved, destination, disabled, quotes, change, browse, target, prompt }: {
  target: Ref<QuoteTarget>
  prompt: RefObject<HTMLTextAreaElement | null>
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
    return selectedPassage(editor) ?? { range: null }
  } })
  const items = quotes?.items ?? []
  const canAdd = destination && (!quotes || (quotes.revision === revision && quotes.destination === destination))
  function check(passage?: SelectedPassage): QuoteProblem | undefined {
    if (!saved) return "quoteUnsaved"
    if (!passage || savedQuote(document, passage.range) !== passage.text) return "quoteInvalid"
    if (items.some(item => rangeKey(item) === rangeKey(passage.range))) return "quoteDuplicate"
    if (items.length >= quoteLimit) return "quoteLimit"
  }
  const unavailable = selection && check(selection.range ? selection : undefined)
  function append({ range, text }: SelectedPassage) {
    if (!destination || !canAdd || disabled) return
    const label = "§ " + clauseOutline(document).get(range.clause)!.number
    change({ revision, destination, items: [...items, { ...range, label, text }] })
  }
  // Only the mounted composer can accept a sheet action. Use its existing
  // update path so model previews and history choices expire together.
  useImperativeHandle(target, () => request => {
    if (quotes && quotes.destination !== destination) return "quoteDestination"
    if (disabled || !canAdd || request.revision !== revision || !prompt.current) return "quoteConflict"
    const problem = check(request)
    if (problem === "quoteDuplicate" && request.ask) {
      const item = items.find(item => rangeKey(item) === rangeKey(request.range))
      if (item?.pin === "omitted") return "quoteOmitted"
    } else if (problem) return problem
    else append(request)
    return prompt.current
  })
  function add() {
    if (!selection?.range || unavailable || !editor) return
    const current = selectedPassage(editor)
    if (current && rangeKey(current.range) === rangeKey(selection.range) && current.text === selection.text) append(current)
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
