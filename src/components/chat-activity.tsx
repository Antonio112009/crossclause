// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useRef, useState } from "react"
import { ArrowLeft, ArrowUpRight, RefreshCw } from "lucide-react"
import { useFormatter, useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { contractLink } from "@/lib/contract-links"
import type { ActivityRequest, ActivityResult, ActivityScope } from "@/lib/chat-activity"
import type { DocumentChatSource } from "./document-chat"

type Lookup = ActivityRequest & { load: DocumentChatSource["activity"]; organisationId: string }

function RecentSaves({ load, organisationId, scope, conversation, revision }: Lookup) {
  const t = useTranslations("documentChat.activity")
  const action = useTranslations("activity")
  const format = useFormatter()
  const [result, setResult] = useState<ActivityResult | null>()
  useEffect(() => {
    const request = new AbortController()
    load({ conversation, scope, revision }, request.signal).then(answer => {
      if (!request.signal.aborted) setResult(answer.scope === scope ? answer : null)
    }).catch(() => {
      if (!request.signal.aborted) setResult(null)
    })
    return () => request.abort()
  }, [load, conversation, scope, revision])

  if (result === undefined) return <p role="status">{t("loading")}</p>
  if (!result) return <p role="alert">{t("failed")}</p>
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
  const t = useTranslations("documentChat.activity")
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
        <ArrowLeft data-icon="inline-start" aria-hidden="true" />{t("back")}
      </Button>
      <Button type="button" size="icon-sm" variant="ghost" title={t("refresh")} aria-label={t("refresh")}
        onClick={() => setAttempt(previous => previous + 1)}><RefreshCw aria-hidden="true" /></Button>
    </div>
    <div className="flex flex-wrap gap-1" role="group" aria-label={t("title")}>
      {(["project", "organisation"] as const).map(value =>
        <Button type="button" key={value} size="sm" variant="ghost" aria-label={t(value)}
          className="aria-pressed:bg-[var(--selection)] aria-pressed:text-primary"
          aria-pressed={value === scope} onClick={() => setScope(value)}>{t(value + "Tab")}</Button>)}
    </div>
    <div className="flex min-h-0 flex-col gap-3 overflow-y-auto p-0.5 [overflow-wrap:anywhere]">
      <RecentSaves key={[scope, attempt, lookup.revision].join(":")} {...lookup} scope={scope} />
    </div>
  </section>
}
