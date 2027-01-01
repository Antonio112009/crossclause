// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { Popover } from "@base-ui/react/popover"
import { ArrowLeft, ArrowUpRight, Columns2, Files, FileText, Search, X } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import type { LinkedSchedule, LoadSchedules, ScheduleClause, ScheduleResult } from "@/lib/chat-schedules"
import type { OrderedDraft } from "@/lib/contract"
import { contractLink } from "@/lib/contract-links"
import type { StoredDraft } from "@/lib/draft-save"
import { navigatePicker } from "./chat-picker-navigation"
import { CompareCurrent } from "./chat-wording"
import { clauseSnippet, filterClauses } from "./use-chat-clause-search"

type Props = {
  conversation: string
  head: number
  revision: number
  draft: OrderedDraft
  load: LoadSchedules
  target: NonNullable<StoredDraft["agentTarget"]>
  agreementLabel: string
  back: () => void
}

// No attachment callback. A schedule can reuse an agreement clause ID.
export function ChatSchedulePicker({ conversation, head, revision, draft, load, target, agreementLabel, back }: Props) {
  const t = useTranslations("documentChat.schedules")
  const chat = useTranslations("documentChat")
  const search = useRef<HTMLInputElement>(null)
  const results = useRef<HTMLDivElement>(null)
  const previous = useRef<HTMLButtonElement>(null)
  const close = useRef<HTMLButtonElement>(null)
  const [query, setQuery] = useState("")
  const [clauseQuery, setClauseQuery] = useState("")
  const [request, setRequest] = useState<{ target?: string }>({})
  const [result, setResult] = useState<ScheduleResult | null>()
  const [clause, setClause] = useState<ScheduleClause>()
  const [comparing, setComparing] = useState(false)
  const selected = !!request.target
  const find = selected ? chat("picker.find") : t("find")

  function select(source?: LinkedSchedule) {
    setResult(undefined)
    setRequest({ target: source?.target })
    setClauseQuery("")
  }
  function goBack() {
    if (comparing) setComparing(false)
    else if (clause) setClause(undefined)
    else if (selected) select()
    else back()
  }

  useLayoutEffect(() => {
    if (!comparing) (search.current ?? previous.current)?.focus()
  }, [request, clause, comparing])
  useEffect(() => {
    const controller = new AbortController()
    const { signal } = controller
    load({ conversation, revision: head, agreementRevision: revision, target: request.target }, signal).then(response => {
      if (!signal.aborted) setResult(response)
    }).catch(() => {
      if (!signal.aborted) setResult(null)
    })
    return () => controller.abort()
  }, [conversation, head, load, request, revision])

  const versions = (item: LinkedSchedule) => t("linked", { revision: item.revision }) +
    (item.head > item.revision ? " · " + t("working", { revision: item.head }) : "")
  const via = (item: LinkedSchedule) => t("via", { names: item.agreements.join(", ") })

  function content() {
    if (result === undefined) return <p role="status">{t("loading")}</p>
    if (result === null) return <div className="chat-picker-preview">
      <p role="alert">{t("error")}</p>
      <Button type="button" size="sm" variant="outline" onClick={() => select()}>{t("reload")}</Button>
    </div>

    const heading = <p className="chat-tool-heading">{t("agreement", { revision })}</p>
    if ("schedules" in result) {
      const term = query.trim().toLowerCase()
      const filtered = result.schedules.filter(item =>
        [item.title, item.snapshot, ...item.agreements, String(item.revision)].join(" ").toLowerCase().includes(term))
      return <div ref={results} className="chat-picker-list">
        {heading}
        {filtered.map(item => <button type="button" key={item.target} onClick={() => select(item)}>
          <Files aria-hidden="true" size={16} />
          <span><bdi>{item.title}</bdi> · <bdi>{item.snapshot}</bdi>
            <small>{versions(item)}</small>
            <small>{via(item)}</small>
          </span>
        </button>)}
        {!filtered.length && <p role="status">{t(result.schedules.length ? "none" : "empty")}</p>}
      </div>
    }

    const { schedule } = result
    const [contractId] = schedule.target.split(":")
    const path = "/workspace/" + target.organisationId + "/projects/" + target.projectId + "/contracts/" + contractId
    const title = <strong><bdi>{schedule.title}</bdi> · <bdi>{schedule.snapshot}</bdi></strong>
    const { matches, words } = filterClauses(clauseQuery, result.clauses)
    if (!clause) return <div ref={results} className="chat-picker-list">
      {heading}
      <div className="grid gap-1 p-2 wrap-anywhere">
        {title}
        <div className="chat-picker-meta">
          <span>{versions(schedule)}</span>
          <a href={contractLink(path, { revision: schedule.revision })} target="_blank" rel="noopener noreferrer">
            {t("open")} <ArrowUpRight aria-hidden="true" size={14} />
          </a>
        </div>
        <span className="text-xs text-[var(--soft)]">{via(schedule)}</span>
      </div>
      {matches.map(row => <button type="button" key={row.id} onClick={() => setClause(row)}>
        <FileText aria-hidden="true" size={16} />
        <span>{row.number}. {row.heading}<small>{clauseSnippet(row.text, words)}</small></span>
      </button>)}
      {!matches.length && <p role="status">{chat("picker.none")}</p>}
    </div>

    if (comparing) return <CompareCurrent target={target} current={{ revision, draft }} agreementLabel={agreementLabel} documentPending={false}
      item={{ project: schedule.title, title: schedule.snapshot, projectId: target.projectId, contractId,
        revision: schedule.revision, clause: clause.id, heading: clause.number + ". " + clause.heading,
        snippet: clauseSnippet(clause.text, words) }} />

    return <div className="chat-picker-preview">
      <div>
        {title}
        <p>{versions(schedule)}</p>
      </div>
      <div className="chat-picker-meta">
        <strong>{clause.number}. {clause.heading}</strong>
        <a href={contractLink(path, { revision: schedule.revision, clause: clause.id })} target="_blank" rel="noopener noreferrer">
          {chat("picker.source")} <ArrowUpRight aria-hidden="true" size={14} />
        </a>
      </div>
      <blockquote>{clause.text}</blockquote>
      <p>{t("plain")}</p>
      <Button type="button" className="h-auto min-h-8 whitespace-normal" onClick={() => setComparing(true)}>
        <Columns2 aria-hidden="true" />{chat("wording.here")}
      </Button>
    </div>
  }

  return <div className="chat-picker-body" onKeyDown={event => navigatePicker(event, search, results, close)}>
    <div>
      <div className="chat-tool-search">
        <Button ref={previous} type="button" size="sm" variant="ghost" className="justify-self-start" onClick={goBack}>
          <ArrowLeft data-icon="inline-start" aria-hidden="true" />
          {clause ? chat("picker.back") : selected ? t("list") : chat("rules.back")}
        </Button>
        <Popover.Close ref={close} aria-label={chat("picker.close")} render={<Button type="button" size="icon-sm" variant="ghost" />}>
          <X aria-hidden="true" />
        </Popover.Close>
      </div>
      {!clause && <div className="chat-tool-search">
        <Search aria-hidden="true" size={16} />
        <input type="search" ref={search} aria-label={find} placeholder={find} value={selected ? clauseQuery : query}
          autoComplete="off" spellCheck={false} onChange={event => {
            if (selected) setClauseQuery(event.currentTarget.value)
            else setQuery(event.currentTarget.value)
            if (results.current) results.current.scrollTop = 0
          }} />
      </div>}
    </div>
    {content()}
  </div>
}
