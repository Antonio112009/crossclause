// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useRef, useState } from "react"
import { ArrowLeft, ArrowUpRight, RefreshCw } from "lucide-react"
import { useFormatter, useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { contractLink } from "@/lib/contract-links"
import type { ActivityRequest, ActivityResult, ActivityScope, LocalLookup, QuestionResult } from "@/lib/chat-activity"
import type { DocumentChatSource } from "./document-chat"

type Lookup = ActivityRequest & LocalLookup & { load: DocumentChatSource["lookup"]; organisationId: string }

function QuestionDirectory({ result, organisationId }: { result: QuestionResult; organisationId: string }) {
  const t = useTranslations("documentChat.questions")
  const open = useTranslations("documentChat.activity")
  const decision = useTranslations("draftingDecisions")
  const [filter, setFilter] = useState("")
  const query = filter.trim().toLowerCase()
  const count = result.drafts.reduce((sum, draft) => sum + draft.questions.length, 0)
  const groups = result.drafts.flatMap(draft => {
    const questions = draft.questions.filter(question =>
      [draft.project, draft.title, question.label].some(value => value.toLowerCase().includes(query)))
    return questions.length ? [{ ...draft, total: draft.questions.length, questions }] : []
  })
  return <>
    <div role="status">
      <h3 className="font-semibold text-base">{result.name}</h3>
      <p className="mt-1 text-xs text-[var(--soft)]">{count ? t("total", { count }) : t("empty")}</p>
    </div>
    {count > 0 && <>
      <input type="search" aria-label={t("find")} placeholder={t("find")} autoComplete="off"
        value={filter} onChange={event => setFilter(event.currentTarget.value)} />
      {!groups.length && <p role="status">{t("noMatch")}</p>}
      <ul className="grid gap-2">
        {groups.map(draft => {
          const href = "/workspace/" + organisationId + "/projects/" + draft.projectId + "/contracts/" + draft.contractId
          return <li key={href} className="rounded-lg border border-border p-3">
            {result.scope === "organisation" && <p className="text-xs text-[var(--soft)]">{draft.project}</p>}
            <h4 className="mb-1 flex items-baseline justify-between gap-2 text-sm font-semibold">
              {draft.title}<span className="shrink-0 text-xs tabular-nums text-[var(--soft)]">
                {draft.questions.length === draft.total ? draft.total : t("matches", { count: draft.questions.length, total: draft.total })}
              </span>
            </h4>
            <ul className="divide-y divide-border">
              {draft.questions.map(question => <li key={question.id}>
                <a href={href + "#questions?id=" + encodeURIComponent(question.id)} target="_blank" rel="noopener noreferrer"
                  className="flex items-start justify-between gap-2 py-2 text-primary hover:underline focus-visible:outline-primary">
                  <span>{question.label}
                    {question.needsReview && <strong className="block text-xs text-foreground">{decision("needsReview")}</strong>}
                    <span className="sr-only"> {open("newTab")}</span>
                  </span>
                  <ArrowUpRight aria-hidden="true" size={15} className="mt-0.5 shrink-0" />
                </a>
              </li>)}
            </ul>
          </li>
        })}
      </ul>
    </>}
  </>
}

function LookupResult({ load, organisationId, scope, conversation, revision, action: kind }: Lookup) {
  const t = useTranslations("documentChat.activity")
  const status = useTranslations("documentChat." + kind)
  const action = useTranslations("activity")
  const format = useFormatter()
  const [result, setResult] = useState<ActivityResult | QuestionResult | null>()
  useEffect(() => {
    const request = new AbortController()
    load({ conversation, scope, revision, action: kind }, request.signal).then(answer => {
      const matches = answer.scope === scope && (kind === "questions" ? "drafts" in answer : "items" in answer)
      if (!request.signal.aborted) setResult(matches ? answer : null)
    }).catch(() => {
      if (!request.signal.aborted) setResult(null)
    })
    return () => request.abort()
  }, [load, conversation, scope, revision, kind])

  if (result === undefined) return <p role="status">{status("loading")}</p>
  if (!result) return <p role="alert">{status("failed")}</p>
  if ("drafts" in result) return <QuestionDirectory result={result} organisationId={organisationId} />
  return <>
    <div role="status">
      <h3 className="font-semibold text-base">{result.name}</h3>
      <p className="mt-1 text-xs text-[var(--soft)]">{t("limit")}</p>
    </div>
    <ol className="grid gap-2">
      {result.items.map(item => {
        const href = "/workspace/" + organisationId + "/projects/" + item.projectId + "/contracts/" + item.contractId
        const label = item.restoredFrom !== null ? action("restored", { revision: item.restoredFrom }) :
          item.undoesRevision !== null ? action("reversed", { revision: item.undoesRevision }) :
            action(item.revision === 1 ? "created" : "saved")
        return <li key={href}>
          <a href={contractLink(href, { revision: item.revision })} target="_blank" rel="noopener noreferrer"
            className="grid gap-1 rounded-lg border border-border p-3 text-xs hover:border-primary hover:bg-muted focus-visible:outline-primary">
            {scope === "organisation" && <span className="text-[var(--soft)]">{item.project}</span>}
            <span className="flex items-start justify-between gap-2 text-sm font-semibold text-primary">
              {item.title}<ArrowUpRight size={16} className="shrink-0" aria-hidden="true" />
            </span>
            <span>{t("revision", { revision: item.revision })} · {label}</span>
            <span className="flex flex-wrap gap-x-2 text-[var(--soft)]"><span>{item.author}</span><time dateTime={item.savedAt}>
              {format.dateTime(new Date(item.savedAt), { timeZone: "UTC", dateStyle: "medium", timeStyle: "short" })} UTC
            </time></span>
            <span className="sr-only">{t("newTab")}</span>
          </a>
        </li>
      })}
    </ol>
  </>
}

export function ChatActivity({ close, ...lookup }: Lookup & { close: () => void }) {
  const t = useTranslations("documentChat." + lookup.action)
  const shared = useTranslations("documentChat.activity")
  const back = useRef<HTMLButtonElement>(null)
  const [scope, setScope] = useState<ActivityScope>(lookup.scope)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => { back.current?.focus({ preventScroll: true }) }, [])
  return <section aria-label={t("title")} className="flex min-h-0 flex-col gap-3 p-[var(--chat-inset)]"
    onKeyDown={event => {
      if (event.key !== "Escape" || event.nativeEvent.isComposing) return
      event.preventDefault()
      event.stopPropagation()
      close()
    }}>
    <div className="flex items-center justify-between">
      <Button ref={back} type="button" size="sm" variant="ghost" onClick={close}>
        <ArrowLeft data-icon="inline-start" aria-hidden="true" />{shared("back")}
      </Button>
      <Button type="button" size="icon-sm" variant="ghost" title={t("refresh")} aria-label={t("refresh")}
        onClick={() => setAttempt(previous => previous + 1)}><RefreshCw aria-hidden="true" /></Button>
    </div>
    <div className="flex flex-wrap gap-1" role="group" aria-label={t("title")}>
      {(["project", "organisation"] as const).map(value =>
        <Button type="button" key={value} size="sm" variant="ghost" aria-label={t(value)}
          className="aria-pressed:bg-[var(--selection)] aria-pressed:text-primary"
          aria-pressed={value === scope} onClick={() => setScope(value)}>{shared(value + "Tab")}</Button>)}
    </div>
    <div className="flex min-h-0 flex-col gap-3 overflow-y-auto p-1.5 [overflow-wrap:anywhere]">
      <LookupResult key={[scope, attempt, lookup.revision].join(":")} {...lookup} scope={scope} />
    </div>
  </section>
}
