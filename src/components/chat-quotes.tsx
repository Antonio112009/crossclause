// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEditorState, type Editor, type JSONContent } from "@tiptap/react"
import { useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type Ref, type RefObject } from "react"
import { ArrowUpRight, CircleMinus, CirclePlus, Pin, Quote, Undo2, X } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { quoteLimit, rangeKey, resolveChatQuotes, savedQuote, validChatRanges, type ChatRange } from "@/lib/chat-quotes"
import { selectionForNote, type OrderedDraft } from "@/lib/contract"
import { clauseOutline } from "@/lib/clause-hierarchy"
import { sameClauseWording } from "@/lib/draft-merge"
import type { ChatPassage } from "@/lib/document-conversation"

// Keep a reference to the immutable clause in this editor only. Both request
// paths use includedRanges, which projects only the identity and positions.
type QuoteItem = ChatRange & {
  text: string; label: string; pin?: "included" | "omitted"
  basis?: JSONContent
}
export type QuoteSet = { items: QuoteItem[]; revision: number; destination: string; retainedAt?: number; wordingSize?: number }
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

export function quoteProblem(document: OrderedDraft, quotes?: QuoteSet, passage?: SelectedPassage): QuoteProblem | undefined {
  if (!passage || savedQuote(document, passage.range) !== passage.text) return "quoteInvalid"
  if (quotes?.items.some(item => rangeKey(item) === rangeKey(passage.range))) return "quoteDuplicate"
  if (quotes && quotes.items.length >= quoteLimit) return "quoteLimit"
}

export function includedRanges(set?: QuoteSet) {
  return set?.items.filter(item => item.pin !== "omitted").map(({ clause, from, to }) => ({ clause, from, to }))
}

export function nextQuotes(set?: QuoteSet): QuoteSet | undefined {
  if (!set) return
  const items = set.items.filter(item => item.pin).map(item => ({ ...item, pin: "included" as const }))
  if (items.length) return { items, revision: set.revision, destination: set.destination, wordingSize: set.wordingSize }
}

type QuoteProps = {
  target: Ref<QuoteTarget>
  prompt: RefObject<HTMLTextAreaElement | null>
  editor: Editor | null
  document: OrderedDraft
  revision: number
  saved: boolean
  destination?: string
  disabled: boolean
  whole?: boolean
  quotes?: QuoteSet
  change: (quotes?: QuoteSet) => void
  browse: (passage: ChatPassage, origin: HTMLButtonElement) => void
}

export function ChatQuotes({ editor, document, revision, saved, destination, disabled, quotes, change, browse, target, prompt, whole }: QuoteProps) {
  const t = useTranslations("documentChat")
  const selection = useEditorState({ editor, selector: ({ editor }) => {
    if (!editor || editor.state.selection.empty) return null
    return selectedPassage(editor) ?? { range: null }
  } })
  const items = quotes?.items ?? []
  const canAdd = destination && (!quotes || (quotes.revision === revision && quotes.destination === destination))
  const review = !!quotes && saved && destination === quotes.destination && revision > quotes.revision &&
    (whole || quotes.retainedAt !== revision) && items.some(item => item.pin !== "omitted")
  function check(passage?: SelectedPassage): QuoteProblem | undefined {
    if (!saved) return "quoteUnsaved"
    return quoteProblem(document, quotes, passage)
  }
  const unavailable = selection && check(selection.range ? selection : undefined)
  function append({ range, text }: SelectedPassage) {
    if (!destination || !canAdd || disabled) return
    const label = "§ " + clauseOutline(document).get(range.clause)!.number
    change({ revision, destination, items: [...items, { ...range, label, text, basis: document.clauses[range.clause] }] })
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
  return <>
    {selection && canAdd && (!quotes || saved) && (unavailable ?
      <p role="status" className="document-chat-speaker">{t(unavailable)}</p> :
      <Button type="button" size="sm" variant="outline" disabled={disabled} onMouseDown={event => event.preventDefault()} onClick={add}>
        <Quote aria-hidden="true" />{t("quoteSelection")}
      </Button>)}
    {quotes && <QuoteList key={review ? [quotes.revision, revision, ...items.map(rangeKey)].join("/") : "attached"}
      {...{ editor, document, revision, disabled, quotes, change, browse, prompt, review, whole }} selection={selection} />}
  </>
}

function QuoteList({ editor, document, revision, disabled, quotes, change, browse, prompt, review, selection, whole }:
  Pick<QuoteProps, "editor" | "document" | "revision" | "disabled" | "change" | "browse" | "prompt" | "whole"> & {
    quotes: QuoteSet; review: boolean; selection: SelectedPassage | { range: null } | null
  }) {
  const t = useTranslations("documentChat")
  const model = useTranslations("modelChat")
  const { items } = quotes
  const id = useId()
  // A new revision or change of sources remounts this list. Nothing staged
  // here is attached to the question until the entire set is confirmed.
  const [choices, setChoices] = useState<Record<number, SelectedPassage | undefined>>({})
  const notice = useRef<HTMLDivElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const activeRow = useRef<number | null>(null)
  useLayoutEffect(() => {
    const area = notice.current?.closest(".chat-compose-area")
    if (!area || !notice.current) return
    const bottom = notice.current.getBoundingClientRect().bottom - area.getBoundingClientRect().bottom
    if (bottom > 0) area.scrollTop += bottom + 6
  }, [review, revision])
  useLayoutEffect(() => {
    if (activeRow.current === null || !list.current) return
    const row = list.current.children[activeRow.current]
    activeRow.current = null
    // The originating button is replaced. Keep keyboard focus and the new
    // wording in the same row without scrolling the agreement.
    const action = row.querySelector<HTMLButtonElement>("[data-replace]")
    action?.focus({ preventScroll: true })
    const bounds = list.current.getBoundingClientRect()
    const bottom = row.getBoundingClientRect().bottom - bounds.bottom
    const top = (action ?? row).getBoundingClientRect().top - bounds.top
    list.current.scrollTop += Math.min(top - 2, Math.max(0, bottom + 2))
  }, [choices])
  const candidates = useMemo(() => {
    if (!review) return []
    const outline = clauseOutline(document)
    return items.map((item, index) => {
      const choice = choices[index]
      // Even the same words at the same offsets can be a different occurrence.
      if (!choice && !sameClauseWording(item.basis, document.clauses[item.clause])) return
      const { clause, from, to } = choice?.range ?? item
      const text = choice?.text ?? item.text
      if (savedQuote(document, { clause, from, to }) !== text) return
      return { clause, from, to, text, label: "§ " + outline.get(clause)!.number, pin: item.pin, basis: document.clauses[clause] }
    })
  }, [review, document, items, choices])
  const missing = candidates.filter(item => !item).length
  function problem() {
    if (!missing || !selection) return
    if (!selection.range || savedQuote(document, selection.range) !== selection.text) return "quoteInvalid"
    const key = rangeKey(selection.range)
    if (candidates.some(item => item && rangeKey(item) === key)) return "quoteDuplicate"
  }
  const conflict = problem()
  function choose(index: number) {
    if (choices[index]) {
      activeRow.current = index
      return setChoices({ ...choices, [index]: undefined })
    }
    if (!editor || !selection?.range || conflict) return
    const current = selectedPassage(editor)
    if (current && rangeKey(current.range) === rangeKey(selection.range) && current.text === selection.text) {
      activeRow.current = index
      setChoices({ ...choices, [index]: current })
    }
  }
  function confirm() {
    if (!review || disabled || missing) return
    const next = candidates.flatMap(item => item ? [item] : [])
    const ranges = next.map(({ clause, from, to }) => ({ clause, from, to }))
    const resolved = validChatRanges(ranges) && resolveChatQuotes(document, revision, ranges)
    if (!resolved || next.length !== items.length || next.some((item, i) => item.text !== resolved.quotes[i].text)) return
    change({ revision, destination: quotes.destination, items: next })
    prompt.current?.focus()
  }
  function replace(item: QuoteItem, next?: QuoteItem) {
    const remaining = items.flatMap(entry => entry !== item ? [entry] : next ? [next] : [])
    const changed = (item.pin !== "omitted") !== (!!next && next.pin !== "omitted")
    const retainedAt = changed ? undefined : quotes.retainedAt
    change(remaining.length ? { ...quotes, items: remaining, retainedAt } : undefined)
  }
  return <div className="grid min-w-0 gap-1" role="group" aria-label={t("quotedWording")}>
      <p className="document-chat-speaker font-semibold" aria-live="polite">{t("quoteCount", {
        count: items.filter(item => item.pin !== "omitted").length, revision: quotes.revision,
      })}</p>
      <div ref={list} className="chat-quote-set">{items.map((item, index) => {
        const { clause, from, to, label } = item
        const omitted = item.pin === "omitted"
        const number = items.slice(0, index + 1).filter(entry => (entry.pin === "omitted") === omitted).length
        const pin = t(omitted ? "unpinOmitted" : item.pin ? "unpinQuote" : "pinQuote", { number })
        const remove = t(omitted ? "removeOmitted" : "removeQuote", { number })
        const toggle = t(omitted ? "restoreQuote" : "omitQuote", { number })
        const ToggleIcon = omitted ? CirclePlus : CircleMinus
        const current = candidates[index]
        const name = id + "-" + index
        return <div className="chat-quote" key={rangeKey(item)} data-omitted={omitted || undefined} role="group" aria-labelledby={name}>
          <div className="flex items-center gap-1">
            <Button id={name} type="button" variant="ghost" size="sm" className="mr-auto" disabled={disabled}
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
          {review && <div className="chat-quote-review">
            {current ? <>
              <Button type="button" variant="ghost" size="sm" disabled={disabled}
                onClick={event => browse({ clause: current.clause, label: current.label, revision,
                  range: { from: current.from, to: current.to } }, event.currentTarget)}>
                {t("quoteInRevision", { revision, clause: current.label })}<ArrowUpRight aria-hidden="true" />
              </Button>
              {choices[index] && <>
                <Button type="button" data-replace="" variant="ghost" size="icon-sm" className="ml-auto" disabled={disabled}
                  aria-label={t("undoReplacement")} title={t("undoReplacement")} onClick={() => choose(index)}><Undo2 aria-hidden="true" /></Button>
                <p className="min-w-full" dir="auto">{current.text}</p>
              </>}
            </> : <>
              <p>{t("quoteReselect")}</p>
              <Button type="button" data-replace="" variant="outline" size="sm" disabled={disabled || !selection?.range || !!conflict}
                onMouseDown={event => event.preventDefault()} onClick={() => choose(index)}>{t("useSelection")}</Button>
            </>}
          </div>}
        </div>
      })}</div>
      {review && <div ref={notice} className="grid min-w-0 gap-1 text-xs" role="alert">
        <p>{conflict ? t(conflict) : missing ? t("quoteChanged", { count: missing, revision }) :
          t(Object.values(choices).some(Boolean) ? "checkReplacements" : "quotesUnchanged")}</p>
        <Button type="button" variant="outline" size="sm" className="h-auto min-h-7 whitespace-normal"
          disabled={disabled || !!missing} onClick={confirm}>{t("updateQuotes", { revision })}</Button>
        {whole ? <p>{t("wholeCurrent")}</p> : <Button type="button" variant="ghost" size="sm" className="h-auto min-h-7 whitespace-normal"
          disabled={disabled} onClick={() => {
            change({ ...quotes, retainedAt: revision })
            prompt.current?.focus()
          }}>{model("keepRevision", { revision: quotes.revision })}</Button>}
      </div>}
    </div>
}
