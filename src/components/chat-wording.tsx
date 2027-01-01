// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { ArrowLeft, ArrowUpRight, Columns2, Search } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button, buttonVariants } from "@/components/ui/button"
import type { ActivityScope } from "@/lib/chat-activity"
import { wordingBody, type WordingResult } from "@/lib/chat-wording"
import { contractLink } from "@/lib/contract-links"
import type { ConfirmedDraft, StoredDraft } from "@/lib/draft-save"
import { parseWorkspaceSearch, searchQueryLimit } from "@/lib/workspace-search"
import { ChatLocalProcessing } from "./chat-local-processing"
import type { ChatAction } from "./chat-tools"
import type { QuoteSet } from "./chat-quotes"
import type { DocumentChatSource } from "./document-chat"
import { clauseSnippet, useChatClauseSearch } from "./use-chat-clause-search"

type Match = WordingResult["items"][number]
type Current = {
  agreementLabel: string
  target: NonNullable<StoredDraft["agentTarget"]>
  current: ConfirmedDraft
  documentPending: boolean
}

function sourceKey(item: Pick<Match, "projectId" | "contractId" | "revision" | "clause">) {
  return [item.projectId, item.contractId, item.revision, item.clause].join("/")
}

function compareHref(organisationId: string, left: string, right: string) {
  return "/workspace/" + organisationId + "/search/compare?" + new URLSearchParams({ left, right })
}

export function CompareCurrent({ item, target, current, agreementLabel, documentPending, back }: Current & { item: Match; back?: () => void }) {
  const t = useTranslations("documentChat.wording")
  const shared = useTranslations("documentChat.activity")
  const picker = useTranslations("documentChat.picker")
  const field = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLOListElement>(null)
  const [query, setQuery] = useState("")
  const { matches, words } = useChatClauseSearch(query, current.draft)
  useLayoutEffect(() => { field.current?.focus({ preventScroll: true }) }, [])

  return <section aria-label={t("here")} className="flex min-h-0 flex-col gap-3 overflow-y-auto p-[var(--chat-inset)]"
    onKeyDown={event => {
      if (!back || event.key !== "Escape" || event.nativeEvent.isComposing) return
      event.preventDefault()
      event.stopPropagation()
      back()
    }}>
    {back && <Button type="button" size="sm" variant="ghost" className="self-start" onClick={back}>
      <ArrowLeft data-icon="inline-start" aria-hidden="true" />{t("results")}
    </Button>}
    <div className="grid gap-1 rounded-lg bg-muted p-3 text-xs [overflow-wrap:anywhere]">
      <p className="text-[var(--soft)]">{item.project} · {item.title}</p>
      <strong className="text-sm">{item.heading} · {shared("revision", { revision: item.revision })}</strong>
      {item.snippet && <p className="leading-relaxed">{item.snippet}</p>}
    </div>
    <div className="grid gap-1.5">
      <p className="text-xs text-[var(--soft)]">{agreementLabel}</p>
      <h3 className="font-semibold">{t("choose", { revision: current.revision })}</h3>
      {documentPending && <p role="status" className="text-xs">{t("pending")}</p>}
      <input ref={field} type="search" aria-label={picker("find")} placeholder={picker("find")}
        value={query} autoComplete="off" spellCheck={false} onChange={event => {
          setQuery(event.currentTarget.value)
          if (list.current) list.current.scrollTop = 0
        }} />
      <p className="text-xs text-[var(--soft)]">{t("openPair")}</p>
    </div>
    {!matches.length && <p role="status">{picker("none")}</p>}
    <ol ref={list} className="grid min-h-24 gap-2 overflow-y-auto p-1 [overflow-wrap:anywhere]">
      {matches.map(({ id, heading, number, text }) => {
        const left = sourceKey({ ...target, revision: current.revision, clause: id })
        return <li key={id}>
          <a href={compareHref(target.organisationId, left, sourceKey(item))} target="_blank" rel="noopener noreferrer"
            className="grid gap-1 rounded-lg border border-border p-3 hover:border-primary focus-visible:outline-primary">
            <strong className="flex items-start justify-between gap-1 text-sm text-primary">
              {number}. {heading}<ArrowUpRight aria-hidden="true" size={15} className="mt-0.5 shrink-0" />
            </strong>
            <span className="text-xs leading-relaxed">{clauseSnippet(text, words)}</span>
            <span className="sr-only">{shared("newTab")}</span>
          </a>
        </li>
      })}
    </ol>
  </section>
}

function Matches({ result, organisationId, choose }: {
  result: WordingResult; organisationId: string; choose: (item: Match, button: HTMLButtonElement) => void
}) {
  const t = useTranslations("documentChat.wording")
  const shared = useTranslations("documentChat.activity")
  const [selected, setSelected] = useState<string[]>([])
  const workspace = "/workspace/" + organisationId
  const count = result.items.length
  return <>
    <div role="status" className="flex flex-wrap items-center justify-between gap-1 text-xs">
      <strong>{result.name}</strong>
      <span>{!count ? t("empty") : t(result.more ? "limited" : "count", { count })}</span>
    </div>
    {count > 1 && <div className="sticky top-0 z-10 bg-background py-1 text-xs text-[var(--soft)]">
      {selected.length === 2
        ? <a className={buttonVariants({ size: "sm" })} target="_blank" rel="noopener noreferrer"
            href={compareHref(organisationId, selected[0], selected[1])}>
            <Columns2 aria-hidden="true" />{t("compare")}<span className="sr-only">{shared("newTab")}</span>
          </a>
        : t("pick", { count: selected.length })}
    </div>}
    <ol className="grid gap-2">
      {result.items.map(item => {
        const path = workspace + "/projects/" + item.projectId + "/contracts/" + item.contractId
        const key = sourceKey(item)
        const checked = selected.includes(key)
        return <li key={key} className="rounded-lg border border-border bg-background p-3 has-checked:border-primary">
          <div className="flex items-start justify-between gap-2">
            <a href={contractLink(path, { revision: item.revision, clause: item.clause })} target="_blank" rel="noopener noreferrer"
              className="group grid gap-1 text-xs focus-visible:outline-primary">
              <span className="text-[var(--soft)]">{result.scope === "organisation" && item.project + " · "}{item.title}</span>
              <span className="flex items-start gap-1 text-sm font-semibold text-primary group-hover:underline">
                {item.heading}<ArrowUpRight aria-hidden="true" size={15} className="mt-0.5 shrink-0" />
              </span>
              <span className="text-[var(--soft)]">{shared("revision", { revision: item.revision })}</span>
              <span className="sr-only">{shared("newTab")}</span>
            </a>
            {count > 1 && <label className="flex size-8 shrink-0 items-center justify-center">
              <input type="checkbox" checked={checked} disabled={!checked && selected.length === 2}
                className="size-4 accent-primary" aria-label={t("select", { title: item.title, heading: item.heading })}
                onChange={() => setSelected(checked ? selected.filter(id => id !== key) : [...selected, key])} />
            </label>}
          </div>
          {item.snippet && <p className="mt-2 text-sm leading-relaxed">{item.snippet}</p>}
          <Button type="button" variant="ghost" size="sm" className="mt-2 h-auto max-w-full py-1 text-primary whitespace-normal"
            onClick={event => choose(item, event.currentTarget)}>
            <Columns2 data-icon="inline-start" aria-hidden="true" />{t("here")}
          </Button>
        </li>
      })}
    </ol>
  </>
}

export function ChatWording({ conversation, load, target, current, agreementLabel, documentPending, fullSearch, quotes, close }: Current & {
  conversation: string; load: DocumentChatSource["wording"]; fullSearch?: ChatAction; quotes?: QuoteSet; close: () => void
}) {
  const t = useTranslations("documentChat.wording")
  const shared = useTranslations("documentChat.activity")
  const field = useRef<HTMLInputElement>(null)
  const pending = useRef<AbortController | undefined>(undefined)
  const [scope, setScope] = useState<ActivityScope>("project")
  const [query, setQuery] = useState("")
  const [result, setResult] = useState<WordingResult | "loading" | "failed">()
  const [choice, setChoice] = useState<Match>()
  const opener = useRef<HTMLButtonElement | null>(null)
  const request = { scope, conversation, revision: current.revision, query: query.trim() }
  const valid = !!parseWorkspaceSearch(query)
  useLayoutEffect(() => {
    if (!choice && opener.current) {
      opener.current.focus({ preventScroll: true })
      opener.current = null
    }
  }, [choice])
  useEffect(() => {
    field.current?.focus({ preventScroll: true })
    return () => pending.current?.abort()
  }, [])

  function clear() {
    pending.current?.abort()
    setResult(undefined)
  }
  async function search() {
    if (!valid || result === "loading") return
    field.current?.focus({ preventScroll: true })
    clear()
    const controller = new AbortController()
    pending.current = controller
    setResult("loading")
    try {
      const answer = await load(request, controller.signal)
      if (!controller.signal.aborted) setResult(answer.scope === scope ? answer : "failed")
    } catch {
      if (!controller.signal.aborted) setResult("failed")
    }
  }

  // Keep the search mounted so the result list, scroll position and selected pair survive a comparison.
  const results = <section aria-label={t("title")} className={choice ? "hidden" : "flex min-h-0 flex-col gap-3 p-[var(--chat-inset)]"}
    onKeyDown={event => {
      if (event.key !== "Escape" || event.nativeEvent.isComposing) return
      event.preventDefault()
      event.stopPropagation()
      close()
    }}>
    <div className="flex flex-wrap items-center justify-between gap-1">
      <Button type="button" size="sm" variant="ghost" onClick={close}>
        <ArrowLeft data-icon="inline-start" aria-hidden="true" />{shared("back")}
      </Button>
      {fullSearch && <Button type="button" size="sm" variant="link" disabled={fullSearch.disabled} onClick={fullSearch.run}>
        {t("full")}<ArrowUpRight aria-hidden="true" />
      </Button>}
    </div>
    <div className="flex min-h-0 flex-col gap-2 overflow-y-auto p-1.5 [overflow-wrap:anywhere]">
      <h3 className="text-base font-semibold">{t("title")}</h3>
      <div className="flex flex-wrap gap-1" role="group" aria-label={t("scope")}>
        {(["project", "organisation"] as const).map(value =>
          <Button type="button" key={value} size="sm" variant="ghost" aria-pressed={value === scope}
            className="aria-pressed:bg-[var(--selection)] aria-pressed:text-primary"
            onClick={() => { if (value !== scope) { clear(); setScope(value) } }}>{shared(value + "Tab")}</Button>)}
      </div>
      <form className="flex flex-col gap-2" onSubmit={event => { event.preventDefault(); void search() }}>
        <input ref={field} type="search" autoComplete="off" maxLength={searchQueryLimit} aria-label={t("query")}
          placeholder={t("query")} value={query} onChange={event => { clear(); setQuery(event.currentTarget.value) }} />
        <p className="text-xs text-[var(--soft)]">{t("hint")}</p>
        {quotes?.items.filter(quote => quote.pin !== "omitted").map((quote, index) => parseWorkspaceSearch(quote.text) &&
          <Button type="button" variant="outline" size="sm" key={index} className="max-w-full self-start"
            aria-label={t("quote", { number: index + 1 })}
            onClick={() => { clear(); setQuery(quote.text.trim()); field.current?.focus() }}>
            {t("quote", { number: index + 1 })}<span className="truncate text-[var(--soft)]">{quote.text}</span>
          </Button>)}
        <Button type="submit" disabled={!valid || result === "loading"}>
          <Search aria-hidden="true" />{t("submit")}
        </Button>
        <ChatLocalProcessing body={valid ? wordingBody(request) : ""} text={valid ? request.query : ""}
          label={t("querySize")} help={t("processing")} />
      </form>
      {result === "loading" ? <p role="status">{t("loading")}</p>
        : result === "failed" ? <p role="alert">{t("failed")}</p>
        : result && <Matches result={result} organisationId={target.organisationId}
          choose={(item, button) => { opener.current = button; setChoice(item) }} />}
    </div>
  </section>
  return <>
    {results}
    {choice && <CompareCurrent item={choice} target={target} current={current} agreementLabel={agreementLabel}
      documentPending={documentPending} back={() => setChoice(undefined)} />}
  </>
}
