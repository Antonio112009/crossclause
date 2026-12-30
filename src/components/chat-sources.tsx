// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useEffectEvent, useId, useRef, useState, useTransition } from "react"
import { ArrowUpRight, BookmarkPlus, Trash2, X } from "lucide-react"
import { useTranslations } from "next-intl"
import { legalBookmarks } from "@/app/workspace/legal-bookmarks"
import { Button } from "@/components/ui/button"
import type { StoredDraft } from "@/lib/draft-save"
import type { LegalBookmark, LegalBookmarkAction, LegalBookmarkResult } from "@/lib/legal-bookmarks"
import { legalSearchSites, legalSearchUrl } from "@/lib/legal-search"

type Scope = { target: NonNullable<StoredDraft["agentTarget"]>; online: boolean }
type Problem = Exclude<LegalBookmarkResult["status"], "ok">
const external = { target: "_blank", rel: "noopener noreferrer", referrerPolicy: "no-referrer" } as const

function OfficialSearch({ kind, online }: { kind: LegalBookmark["kind"]; online: boolean }) {
  const t = useTranslations("chatSources")
  const [query, setQuery] = useState("")
  const href = legalSearchUrl(kind, query, online)
  const address = legalSearchSites[kind].address
  const destination = useId()
  return <div className="flex min-w-0 flex-col gap-1">
    <label className="flex flex-col gap-1">
      <span className="font-medium">{t(kind === "legislation" ? "legislationQuery" : "judgmentQuery")}</span>
      <input type="search" autoComplete="off" spellCheck={false} value={query} aria-describedby={destination}
        onChange={event => setQuery(event.target.value)} />
    </label>
    <span id={destination} className="document-chat-speaker" dir="ltr">{address}</span>
    {href && <a {...external} href={href} title={href} aria-describedby={destination}
      className="inline-flex min-h-8 items-center gap-1 self-start font-medium text-primary underline-offset-2 hover:underline">
      {t(kind === "legislation" ? "legislationLink" : "judgmentLink")}
      <ArrowUpRight aria-hidden="true" className="size-4 shrink-0" />
    </a>}
  </div>
}

function Bookmarks({ target, online }: Scope) {
  const t = useTranslations("chatSources")
  const [items, setItems] = useState<LegalBookmark[]>()
  const [problem, setProblem] = useState<Problem>()
  const [filter, setFilter] = useState("")
  const [adding, setAdding] = useState(false)
  const [busy, start] = useTransition()
  const add = useRef<HTMLButtonElement>(null)
  const needle = filter.trim().toLowerCase()
  const matches = items?.filter(item => [item.title, item.url, item.note, t(item.kind)].some(value => value.toLowerCase().includes(needle)))

  function request(action: LegalBookmarkAction) {
    if (busy) return
    setProblem(undefined)
    start(async () => {
      const result = await legalBookmarks(target, action).catch(() => ({ status: "unavailable" as const }))
      if (result.status !== "ok") {
        if (result.status === "unavailable") setItems(undefined)
        setProblem(result.status)
        return
      }
      setItems(result.items)
      if (action.type === "add") {
        setAdding(false)
        setFilter("")
      }
      if (action.type !== "list") requestAnimationFrame(() => add.current?.focus({ preventScroll: true }))
    })
  }

  const load = useEffectEvent(() => request({ type: "list" }))
  useEffect(() => { load() }, [])

  return <div className="grid min-w-0 grid-cols-1 gap-2 border-t border-border pt-3" aria-busy={busy}>
    <h4 className="font-semibold">{t("bookmarks")}</h4>
    <p className="document-chat-speaker">{t("personal")}</p>
    {items && <Button ref={add} type="button" size="sm" variant="outline" disabled={busy}
      className="h-auto min-h-8 whitespace-normal" aria-expanded={adding} onClick={() => {
        setAdding(!adding)
        setProblem(undefined)
      }}>
      <BookmarkPlus data-icon="inline-start" aria-hidden="true" />{t("add")}
    </Button>}
    {adding && <form autoComplete="off" spellCheck={false} onSubmit={event => {
      event.preventDefault()
      const data = new FormData(event.currentTarget)
      request({ type: "add", url: String(data.get("url")).trim(), title: String(data.get("title")).trim(), note: String(data.get("note")).trim() })
    }}>
      <fieldset disabled={!items || busy} className="flex min-w-0 flex-col gap-2 rounded-lg bg-muted p-2">
        <label>{t("url")}<input name="url" type="url" required autoFocus maxLength={1000} spellCheck={false} /></label>
        <p className="document-chat-speaker">{Object.values(legalSearchSites).map(site => new URL(site.address).hostname).join(" · ")}</p>
        <label>{t("name")}<input name="title" required maxLength={140} /></label>
        <label>{t("note")}<input name="note" maxLength={400} /></label>
        <Button type="submit" size="sm" className="h-auto min-h-8 whitespace-normal" disabled={busy}>{t("save")}</Button>
      </fieldset>
    </form>}
    {problem && <p role="alert">{t(problem)}</p>}
    {problem === "unavailable" && <Button type="button" size="sm" variant="outline" disabled={busy}
      onClick={() => request({ type: "list" })}>{t("retry")}</Button>}
    {!items && !problem && <p role="status">{t("loading")}</p>}
    {items && (items.length === 0 ? <p role="status">{t("empty")}</p> : <>
      <input type="search" autoComplete="off" placeholder={t("filter")} aria-label={t("filter")}
        value={filter} onChange={event => setFilter(event.target.value)} />
      {!matches?.length && <p role="status">{t("noMatches")}</p>}
      <ul className="grid min-w-0 grid-cols-1 gap-3">
        {matches?.map(item => <li key={item.id} className="grid grid-cols-1 gap-1">
          <div className="flex items-start justify-between gap-1">
            <div className="min-w-0">
              <p className="document-chat-speaker">{t(item.kind)}</p>
              {online ? <a {...external} href={item.url} className="font-medium text-primary underline underline-offset-2">
                <bdi>{item.title}</bdi> <ArrowUpRight className="inline size-3.5" aria-hidden="true" />
              </a> : <strong><bdi>{item.title}</bdi></strong>}
            </div>
            <Button type="button" size="icon-sm" variant="ghost" aria-label={t("remove", { title: item.title })}
              title={t("remove", { title: item.title })} disabled={busy} onClick={() => request({ type: "remove", id: item.id })}>
              <Trash2 aria-hidden="true" />
            </Button>
          </div>
          <p className="document-chat-speaker" dir="ltr">{item.url}</p>
          {item.note && <p className="whitespace-pre-wrap" dir="auto">{item.note}</p>}
        </li>)}
      </ul>
    </>)}
  </div>
}

export function ChatSources({ target, online, close }: Scope & { close: () => void }) {
  const t = useTranslations("chatSources")
  const id = useId()
  return <section key={target.organisationId + target.projectId + target.contractId} aria-labelledby={id}
    className="grid min-w-0 grid-cols-1 gap-3 wrap-anywhere [&_a]:scroll-mt-40 [&_button]:scroll-mt-40 [&_input]:scroll-mt-40"
    onKeyDown={event => {
      if (event.key !== "Escape" || event.nativeEvent.isComposing) return
      event.stopPropagation()
      close()
    }}>
    <div className="flex items-center justify-between gap-1">
      <h3 id={id} className="text-base font-semibold">{t("title")}</h3>
      <Button type="button" size="icon-sm" autoFocus variant="ghost" aria-label={t("close")} title={t("close")} onClick={close}>
        <X aria-hidden="true" />
      </Button>
    </div>
    {online ? <>
      <p className="document-chat-speaker">{t("privacy")}</p>
      <OfficialSearch kind="legislation" online={online} />
      <OfficialSearch kind="judgment" online={online} />
    </> : <p className="document-chat-speaker">{t("offline")}</p>}
    <Bookmarks target={target} online={online} />
  </section>
}
