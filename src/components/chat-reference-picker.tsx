// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type RefObject } from "react"
import { Popover } from "@base-ui/react/popover"
import type { Editor } from "@tiptap/react"
import { ArrowLeft, ArrowUpRight, BookOpenCheck, Files, FileText, NotebookText, Plus, Quote, Search, X } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { editorDocument, type ClauseId, type OrderedDraft } from "@/lib/contract"
import type { LoadScenarioBasis } from "@/lib/scenarios"
import { contractLink } from "@/lib/contract-links"
import { savedQuote, wordingSize } from "@/lib/chat-quotes"
import { validClauseNoteRange } from "@/lib/clause-notes"
import { clauseSnippet, useChatClauseSearch } from "./use-chat-clause-search"
import { chatClauseLimit } from "@/lib/chat-clauses"
import { appendClause, type ClauseSet } from "./chat-clause-context"
import { quoteProblem, selectedPassage, type QuoteProblem, type QuoteSet, type SelectedPassage } from "./chat-quotes"
import { ChatRevisionChoice, useChatRevision } from "./chat-revision-choice"
import { ChatRulePicker } from "./chat-rule-picker"
import { ChatSchedulePicker } from "./chat-schedule-picker"
import type { LoadSchedules } from "@/lib/chat-schedules"
import type { StoredDraft } from "@/lib/draft-save"
import { navigatePicker } from "./chat-picker-navigation"
import type { LoadRules } from "@/lib/chat-rules"
import type { LoadFacts } from "@/lib/chat-facts"
import { ChatFactPicker } from "./chat-fact-picker"
import type { ChatSelection } from "./chat-citation"

type LocalLookup = "facts" | "rules"
export type OpenLocalLookup = (section: LocalLookup) => void

type Props = {
  lookupRef?: RefObject<OpenLocalLookup | null>
  editor: Editor
  draft: OrderedDraft
  revision: number
  href: string
  prompt: RefObject<HTMLTextAreaElement | null>
  loadRevision?: LoadScenarioBasis
  local?: {
    conversation: string; facts: LoadFacts; rules: LoadRules; schedules: LoadSchedules
    target: StoredDraft["agentTarget"]; agreementLabel: string
  }
  model?: boolean
  passages?: QuoteSet
  attached?: ClauseSet
  attach: (selection: ChatSelection) => void
}

type Choice = { id: ClauseId; passage?: SelectedPassage; paragraph?: number }

// Positions are relative to the clause content. A string search would lose
// repeated words, paragraph boundaries and the positions of inline objects.
function paragraphs(editor: Editor, draft: OrderedDraft, id: ClauseId) {
  const items: { number: number; passage: SelectedPassage }[] = []
  let number = 0
  editor.schema.nodeFromJSON(editorDocument(draft)).forEach(clause => {
    if (clause.attrs.id !== id) return
    clause.descendants((node, offset) => {
      if (node.type.name !== "paragraph") return
      number++
      const range = { clause: id, from: offset + 1, to: offset + 1 + node.content.size }
      if (validClauseNoteRange(range) && node.content.size === node.textContent.length && node.textContent.trim()) {
        items.push({ number, passage: { range, text: node.textContent } })
      }
      return false
    })
  })
  return items
}

export function ChatReferencePicker(props: Props) {
  const t = useTranslations("documentChat.picker")
  const trigger = useRef<HTMLButtonElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const [host, setHost] = useState<HTMLElement>()
  const [initialLookup, setInitialLookup] = useState<LocalLookup>()
  useImperativeHandle(props.lookupRef, () => (section: LocalLookup) => {
    setInitialLookup(section)
    trigger.current?.click()
  }, [])
  const { prompt } = props
  useEffect(() => {
    const field = prompt.current
    if (!field) return
    function mention(event: globalThis.KeyboardEvent) {
      if (!field || event.key !== "@" || event.isComposing || event.repeat || event.defaultPrevented ||
        event.metaKey || (event.ctrlKey && !event.getModifierState("AltGraph"))) return
      const start = field.selectionStart
      if (start !== field.selectionEnd || (start && !/\s/.test(field.value[start - 1]))) return
      event.preventDefault()
      trigger.current?.click()
    }
    field.addEventListener("keydown", mention)
    return () => field.removeEventListener("keydown", mention)
  }, [prompt])

  return <Popover.Root onOpenChange={open => {
    if (open) setHost(trigger.current?.closest<HTMLElement>(".document-chat") ?? undefined)
    else setInitialLookup(undefined)
  }}>
    <Popover.Trigger ref={trigger} aria-label={t("title")} title={t("shortcut")}
      render={<Button type="button" variant="outline" size="icon-sm" />}>
      <Plus aria-hidden="true" />
    </Popover.Trigger>
    <Popover.Portal container={host}>
      <Popover.Positioner side="top" align="start" sideOffset={6} collisionPadding={6} collisionBoundary={host}>
        <Popover.Popup className="chat-tool-menu chat-picker" aria-label={t("title")} initialFocus={initialLookup ? false : search}
          finalFocus={prompt} onChange={event => event.stopPropagation()}>
          {host && <PickerContents {...props} search={search} initialLookup={initialLookup} />}
        </Popover.Popup>
      </Popover.Positioner>
    </Popover.Portal>
  </Popover.Root>
}

function PickerContents({ editor, draft: latest, revision: head, href, prompt, loadRevision, local, model, passages, attached, attach, search, initialLookup }:
  Props & { search: RefObject<HTMLInputElement | null>; initialLookup?: LocalLookup }) {
  const t = useTranslations("documentChat.picker")
  const chat = useTranslations("documentChat")
  const description = useId()
  const close = useRef<HTMLButtonElement>(null)
  const results = useRef<HTMLDivElement>(null)
  const controls = useRef<HTMLDivElement>(null)
  const locked = attached?.revision ?? passages?.revision
  const { draft, revision, choose, failed } = useChatRevision(latest, head, locked, loadRevision)
  const quotesOnly = !!passages
  const [query, setQuery] = useState("")
  const [lookup, setLookup] = useState<LocalLookup | "schedules" | undefined>(initialLookup)
  const [choice, setChoice] = useState<Choice>()
  const [problem, setProblem] = useState<QuoteProblem>()
  const [selection] = useState(() => {
    const passage = selectedPassage(editor)
    return passage && savedQuote(latest, passage.range) === passage.text ? passage : undefined
  })
  const { label, outline, rows, words, matches } = useChatClauseSearch(query, latest, { draft })
  const row = choice && rows.find(item => item.id === choice.id)
  const passage = choice?.passage
  const parts = useMemo(() => draft && row && !passage && !attached ? paragraphs(editor, draft, row.id) : [],
    [draft, row, passage, attached, editor])
  const unavailable = attached?.items.some(item => item.id === row?.id) ? t("already") :
    attached && attached.items.length >= chatClauseLimit ? t("limit", { count: chatClauseLimit }) : undefined

  useLayoutEffect(() => {
    if (choice) {
      // After confirmation the attached item becomes a duplicate while the
      // picker closes. Only a new choice should move focus into the popup.
      const control = controls.current?.querySelector<HTMLButtonElement>("button:enabled")
      const first = control ?? close.current
      first?.focus({ preventScroll: true })
      const preview = controls.current?.parentElement
      if (preview && !control) preview.scrollTop = preview.scrollHeight
      else if (preview && first) {
        preview.scrollTop = 0
        preview.scrollTop = Math.max(0, first.getBoundingClientRect().bottom - preview.getBoundingClientRect().bottom + 8)
      }
    } else search.current?.focus()
  }, [choice, search, lookup])

  function show(next?: Choice) {
    setChoice(next)
    setProblem(undefined)
  }

  function confirm() {
    if (!draft || !row || unavailable || (locked && revision !== locked)) return
    if (passage) {
      const issue = quoteProblem(draft, passages, passage)
      if (issue) return setProblem(issue)
      const { range, text } = passage
      const item = { ...range, label: "§ " + row.number, text, basis: draft.clauses[row.id] }
      attach({ passages: { items: [...passages?.items ?? [], item], revision, wordingSize: model ? wordingSize(draft) : undefined } })
    } else {
      if (quotesOnly) return
      const clause = { id: row.id, label: label(row.id, outline) + " · " + row.heading }
      attach({ attachment: {
        ...appendClause(attached, clause, revision), retainedAt: undefined, total: model ? draft.order.length : undefined,
      } })
    }
    close.current?.click()
    prompt.current?.focus()
  }

  if (local?.target && !model && lookup === "schedules" && draft) return <ChatSchedulePicker
    key={revision} conversation={local.conversation} load={local.schedules} target={local.target} agreementLabel={local.agreementLabel}
    head={head} revision={revision} draft={draft} back={() => setLookup(undefined)} />

  if (local && !model && lookup === "facts") return <ChatFactPicker conversation={local.conversation}
    revision={head} load={local.facts} back={() => setLookup(undefined)} />

  if (local && !model && lookup === "rules") return <ChatRulePicker conversation={local.conversation} load={local.rules}
    revision={head} href={href} back={() => setLookup(undefined)} inspect={revision === head ? id => {
      if (!rows.some(row => row.id === id)) return
      setLookup(undefined)
      show({ id })
    } : undefined} />

  return <div className="chat-picker-body" onKeyDown={event => navigatePicker(event, search, results, close)}>
    <div>
      <div className="chat-tool-search">
        {choice ? <Button type="button" size="sm" variant="ghost" className="justify-self-start"
          onClick={() => show(choice.paragraph ? { id: choice.id } : undefined)}>
          <ArrowLeft data-icon="inline-start" aria-hidden="true" />{t("back")}
        </Button> : <>
          <Search aria-hidden="true" size={16} />
          <input ref={search} type="search" aria-label={t("find")} placeholder={t("find")} autoComplete="off" spellCheck={false}
            value={query} onChange={event => {
              setQuery(event.currentTarget.value)
              if (results.current) results.current.scrollTop = 0
            }} />
        </>}
        <Popover.Close ref={close} aria-label={t("close")} render={<Button type="button" size="icon-sm" variant="ghost" />}>
          <X aria-hidden="true" />
        </Popover.Close>
      </div>
      {!choice && <div className="flex flex-wrap items-center justify-between">
        {!locked && loadRevision && head > 1 && <ChatRevisionChoice head={head} revision={revision} choose={choose} />}
        {local && !model && revision > 0 && <div className="flex flex-wrap gap-1 p-1">
          {local.target && <Button type="button" variant="ghost" size="sm" className="text-primary" disabled={!draft}
            onClick={() => setLookup("schedules")}>
            <Files aria-hidden="true" data-icon="inline-start" />{chat("schedules.title")}
          </Button>}
          <Button type="button" variant="ghost" size="sm" className="text-primary" onClick={() => setLookup("rules")}>
            <BookOpenCheck aria-hidden="true" data-icon="inline-start" />{chat("rules.title")}
          </Button>
          <Button type="button" variant="ghost" size="sm" className="text-primary" onClick={() => setLookup("facts")}>
            <NotebookText aria-hidden="true" data-icon="inline-start" />{chat("facts.title")}
          </Button>
        </div>}
      </div>}
    </div>
    {row ? <div className="chat-picker-preview">
      <div className="chat-picker-meta">
        <span>{chat("revision", { revision })}</span>
        <a href={contractLink(href, { revision, clause: row.id, range: passage?.range })} target="_blank" rel="noopener noreferrer">
          {t("source")} <ArrowUpRight aria-hidden="true" size={14} />
        </a>
      </div>
      <strong>{label(row.id, outline)} · {row.heading}</strong>
      {passage && <p>{choice.paragraph ? t("paragraph", { number: choice.paragraph }) : t("selection")}</p>}
      {(!quotesOnly || passage) && <blockquote>{passage?.text ?? row.text}</blockquote>}
      <div ref={controls} className="grid min-w-0 gap-2">
        {unavailable && <p role="status">{unavailable}</p>}
        {(!quotesOnly || passage) && <Button type="button" disabled={!!unavailable} onClick={confirm}>{t(passage ? "quote" : "clause")}</Button>}
        {problem && <p role="alert">{chat(problem)}</p>}
        {!attached && !passage && (parts.length ? <>
          <p>{t("paragraphs")}</p>
          {parts.map(({ number, passage }) => <button type="button" key={number} aria-label={t("paragraph", { number })}
            aria-describedby={description + number}
            onClick={() => show({ id: row.id, passage, paragraph: number })}>
            <strong>{t("paragraph", { number })}</strong>
            <small id={description + number}>{clauseSnippet(passage.text, words)}</small>
          </button>)}
        </> : <p>{chat("quoteInvalid")}</p>)}
      </div>
    </div> : <div ref={results} className="chat-picker-list">
      {(locked || !loadRevision || head === 1) && <p className="chat-tool-heading">{chat("revision", { revision })}</p>}
      {!draft && revision > 0 && (failed ? <div className="grid gap-2 p-2">
        <p className="identity-error" role="alert">{t("failed", { revision })}</p>
        {loadRevision && <Button type="button" variant="outline" size="sm" onClick={() => choose(revision)}>{t("retry")}</Button>}
      </div> : <p role="status">{t("loading", { revision })}</p>)}
      {revision === head && !attached && selection && !query.trim() && <button type="button" aria-label={t("selection")} aria-describedby={description}
        onClick={() => show({ id: selection.range.clause, passage: selection })}>
        <Quote aria-hidden="true" size={16} />
        <span>{t("selection")}<small id={description}>{selection.text}</small></span>
      </button>}
      {matches.map(({ id, heading, text, number }) => <button type="button" key={id}
        onClick={() => show({ id })}>
        <FileText aria-hidden="true" size={16} />
        <span>{number}. {heading}<small>{clauseSnippet(text, words)}</small></span>
      </button>)}
      {draft && !matches.length && <p role="status">{t("none")}</p>}
    </div>}
  </div>
}
