// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useLayoutEffect, useMemo, useRef } from "react"
import { ArrowUpRight, Paperclip, Pin, PinOff, X } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { targetTitle, type ClauseId, type OrderedDraft } from "@/lib/contract"
import { clauseOutline } from "@/lib/clause-hierarchy"
import { chatClauseLimit } from "@/lib/chat-clauses"
import type { ChatPassage } from "@/lib/document-conversation"
import type { ResearchTopic } from "@/lib/legal-research"
import { useTargetLabel } from "./use-target-label"

export type ChatClause = { id: ClauseId; label: string; topic?: ResearchTopic }
type ClauseItem = ChatClause & { pin?: "included" | "omitted" }
export type ClauseSet = { items: ClauseItem[]; revision: number; retainedAt?: number; destination?: string; total?: number }

export function appendClause(set: ClauseSet | undefined, clause: ChatClause, revision: number): ClauseSet {
  if (!set) return { items: [clause], revision }
  if (revision !== set.revision || set.items.length >= chatClauseLimit || set.items.some(item => item.id === clause.id)) return set
  return { ...set, items: [...set.items, clause] }
}

export function includedClauses(set?: ClauseSet) {
  return set?.items.filter(item => item.pin !== "omitted").map(item => item.id)
}

// Only model attachments carry the clause count of their source revision.
export function coversAgreement(set?: ClauseSet) {
  return !!set?.total && includedClauses(set)?.length === set.total
}

// A skipped turn counts only when the answer arrives. Preserve the original source.
export function nextAttachment(set?: ClauseSet): ClauseSet | undefined {
  const items = set?.items.filter(item => item.pin).map(item => ({ ...item, pin: "included" as const }))
  return set && items?.length ? { ...set, items, retainedAt: undefined } : undefined
}

export function needsClauseChoice(attachment: ClauseSet, revision: number) {
  return attachment.revision !== revision && (attachment.retainedAt !== revision || coversAgreement(attachment))
}

type RevisionProps = {
  attachment: ClauseSet
  revision: number
  disabled: boolean
  change: (value?: ClauseSet) => void
}

function ClauseRevision({ attachment, revision, disabled, change, draft, whole }: RevisionProps & { draft: OrderedDraft; whole?: boolean }) {
  const t = useTranslations("documentChat")
  const model = useTranslations("modelChat")
  const label = useTargetLabel()
  const { items } = attachment
  const outline = useMemo(() => clauseOutline(draft), [draft])
  const missing = items.filter(({ id }) => !outline.has(id))
  const current = missing.length ? undefined : items.map(({ id, pin }) => ({
    id, pin, label: label(id, outline) + " · " + targetTitle(id, draft.clauses),
  }))
  const notice = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    // A dismissed preview can leave the composer scrolled past the pin.
    // Move only the composer, keeping focus and the agreement in place.
    const area = notice.current?.closest(".chat-compose-area")
    const source = area?.querySelector(".chat-clause-context")
    if (!area || !source || !notice.current) return
    const bounds = area.getBoundingClientRect()
    const top = source.getBoundingClientRect().top - bounds.top - 6
    const bottom = notice.current.getBoundingClientRect().bottom - bounds.bottom + 6
    area.scrollTop += Math.min(top, Math.max(0, bottom))
  }, [items, revision])
  const removed = whole ? "wholeMissing" : items.length === 1 ? "removedSource" : "removedSources"
  return <div ref={notice} role="alert" className="chat-clause-choices grid min-w-0 gap-1">
    <p className="wrap-anywhere">{current ? model("changedRevision", { revision }) :
      t(removed, { revision, clauses: missing.map(item => item.label).join(", ") })}</p>
    {current && <Button type="button" variant="outline" size="sm" disabled={disabled}
      className="h-auto min-h-7 min-w-0 whitespace-normal wrap-anywhere"
      onClick={() => change({ items: current, revision, destination: attachment.destination })}>
      {current.length === 1 ? t("useLatestClause", { clause: current[0].label }) : t("useLatestSet", { revision })}
    </Button>}
    {whole ? current && <p>{t("wholeCurrent")}</p> : <Button type="button" variant="ghost" size="sm" disabled={disabled}
      className="h-auto min-h-7 min-w-0 whitespace-normal"
      onClick={() => change({ ...attachment, retainedAt: revision })}>
      {model("keepRevision", { revision: attachment.revision })}
    </Button>}
  </div>
}

// Focus is only a candidate. Local and provider drafts own independent attachments.
export function ChatClauseContext({ clause, attachment, revision, disabled, model, canPin = true, change, browse, latest, documentPending }: {
  clause?: ChatClause
  attachment?: ClauseSet
  revision: number
  disabled: boolean
  model?: boolean
  canPin?: boolean
  browse: (passage: ChatPassage, origin: HTMLButtonElement) => void
  latest?: OrderedDraft
  documentPending: boolean
  change: (value?: ClauseSet) => void
}) {
  const t = useTranslations("documentChat")
  const provider = useTranslations("modelChat")
  const label = model ? provider("revision", { revision: attachment?.revision ?? revision }) :
    t("revision", { revision: attachment?.revision ?? revision })
  const attach = clause && t("attachClause", { clause: clause.label })
  const scope = model ? "document-chat-speaker chat-model-scope" : "document-chat-scope"
  const list = useRef<HTMLDivElement>(null)
  const last = attachment?.items.at(-1)?.id
  useLayoutEffect(() => {
    // Keep a newly added item visible without moving the agreement or chat.
    if (list.current) list.current.scrollTop = list.current.scrollHeight
  }, [last])
  if (!attachment) return <div className="chat-clause-context">
    <p className={scope}>{label}</p>
    {clause && <Button type="button" size="sm" variant="ghost" disabled={disabled}
      title={attach} onClick={() => change({ items: [clause], revision })}>
      <Paperclip data-icon="inline-start" aria-hidden="true" />
      <span className="truncate">{attach}</span>
    </Button>}
  </div>
  const count = attachment.items.filter(item => item.pin !== "omitted").length
  const multiple = attachment.items.length > 1
  const rows = attachment.items.map(item => {
    const inspect = t("openAttachment", { clause: item.label, revision: attachment.revision })
    const omitted = item.pin === "omitted"
    const pinLabel = t(item.pin ? "unpinClause" : "pinClause")
    const replace = (next?: ClauseItem) => {
      const items = attachment.items.flatMap(entry => entry !== item ? [entry] : next ? [next] : [])
      const changed = !omitted !== (!!next && next.pin !== "omitted")
      change(items.length ? { ...attachment, items, retainedAt: changed ? undefined : attachment.retainedAt } : undefined)
    }
    return <div className="chat-clause-context" key={item.id} data-attached="" data-pin={item.pin}
      role="group" aria-label={item.label} data-clause-id={item.id}>
      <p className={scope} title={item.label}>
        <Button type="button" variant="link" size="xs" disabled={disabled}
          aria-label={inspect} title={inspect} className="h-auto min-h-6 max-w-full px-0 text-start whitespace-normal"
          onClick={event => browse({ clause: item.id, label: item.label, revision: attachment.revision }, event.currentTarget)}>
          <span className="line-clamp-2 min-w-0 wrap-anywhere">{!multiple && label + " · "}{item.label}</span>
          <ArrowUpRight aria-hidden="true" />
        </Button>
      </p>
      {item.pin && <Button type="button" size="sm" variant="ghost" className="chat-clause-toggle" disabled={disabled}
        onClick={() => replace({ ...item, pin: omitted ? "included" : "omitted" })}>
        {t(omitted ? "includeNow" : "omitOnce")}
      </Button>}
      {canPin && <Button type="button" size="icon-sm" variant="ghost" disabled={disabled}
        aria-label={pinLabel} title={pinLabel} className={item.pin ? "bg-background" : undefined}
        onClick={() => replace(omitted ? undefined : { ...item, pin: item.pin ? undefined : "included" })}>
        {item.pin ? <PinOff aria-hidden="true" /> : <Pin aria-hidden="true" />}
      </Button>}
      <Button type="button" size="icon-sm" variant="ghost" disabled={disabled}
        aria-label={t("removeClause")} title={t("removeClause")} onClick={() => replace()}>
        <X aria-hidden="true" />
      </Button>
    </div>
  })
  return <>
    {multiple ? <>
      <p className="document-chat-speaker" role="status">{label} · {count === 0 ? t("omittedSet") :
        t(model ? "selectedModel" : "selectedLocal", { count, total: rows.length })}</p>
      <div className="chat-clause-set" ref={list}>{rows}</div>
    </> : rows}
    {!multiple && count === 0 && <p className="document-chat-speaker" role="status">{t(model ? "omittedModel" : "omittedLocal")}</p>}
    {count > 0 && latest && (documentPending ? <p role="status">{t("clausePending")}</p> :
      needsClauseChoice(attachment, revision) && <ClauseRevision draft={latest} attachment={attachment}
        whole={coversAgreement(attachment)} revision={revision} disabled={disabled} change={change} />)}
  </>
}
