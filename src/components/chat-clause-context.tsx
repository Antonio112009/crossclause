// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useLayoutEffect, useMemo, useRef } from "react"
import { ArrowUpRight, Paperclip, Pin, PinOff, X } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { targetTitle, type ClauseId, type OrderedDraft } from "@/lib/contract"
import { clauseOutline } from "@/lib/clause-hierarchy"
import type { ChatPassage } from "@/lib/document-conversation"
import type { ResearchTopic } from "@/lib/legal-research"
import { useTargetLabel } from "./use-target-label"

export type ChatClause = { id: ClauseId; label: string; topic?: ResearchTopic }
export type AttachedClause = ChatClause & { revision: number; pin?: "included" | "omitted"; retainedAt?: number }

// A skipped turn counts only when the answer arrives. Preserve the original source.
export function nextAttachment<T extends AttachedClause>(attachment?: T): T | undefined {
  return attachment?.pin ? { ...attachment, pin: "included", retainedAt: undefined } : undefined
}

export function needsClauseChoice(attachment: AttachedClause, revision: number) {
  return attachment.revision !== revision && attachment.retainedAt !== revision
}

type RevisionProps = {
  attachment: AttachedClause
  revision: number
  disabled: boolean
  change: (value?: AttachedClause) => void
}

function ClauseRevision({ attachment, revision, disabled, change, draft }: RevisionProps & { draft: OrderedDraft }) {
  const t = useTranslations("documentChat")
  const model = useTranslations("modelChat")
  const label = useTargetLabel()
  const { id, pin } = attachment
  const outline = useMemo(() => clauseOutline(draft), [draft])
  const current = outline.has(id) ? label(id, outline) + " · " + targetTitle(id, draft.clauses) : undefined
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
  }, [id, revision])
  return <div ref={notice} role="alert" className="chat-clause-choices grid min-w-0 gap-1">
    <p>{current ? model("changedRevision", { revision }) : t("removedSource", { revision })}</p>
    {current && <Button type="button" variant="outline" size="sm" disabled={disabled}
      className="h-auto min-h-7 min-w-0 whitespace-normal wrap-anywhere"
      onClick={() => change({ id, pin, label: current, revision })}>
      {t("useLatestClause", { clause: current })}
    </Button>}
    <Button type="button" variant="ghost" size="sm" disabled={disabled}
      className="h-auto min-h-7 min-w-0 whitespace-normal"
      onClick={() => change({ ...attachment, retainedAt: revision })}>
      {model("keepRevision", { revision: attachment.revision })}
    </Button>
  </div>
}

// Focus is only a candidate. Local and provider drafts own independent attachments.
export function ChatClauseContext({ clause, attachment, revision, disabled, model, canPin = true, change, browse, latest, documentPending }: {
  clause?: ChatClause
  attachment?: AttachedClause
  revision: number
  disabled: boolean
  model?: boolean
  canPin?: boolean
  browse: (passage: ChatPassage, origin: HTMLButtonElement) => void
  latest?: OrderedDraft
  documentPending: boolean
  change: (value?: AttachedClause) => void
}) {
  const t = useTranslations("documentChat")
  const provider = useTranslations("modelChat")
  const label = model ? provider("revision", { revision: attachment?.revision ?? revision }) :
    t("revision", { revision: attachment?.revision ?? revision })
  const attach = clause && t("attachClause", { clause: clause.label })
  const inspect = attachment && t("openAttachment", { clause: attachment.label, revision: attachment.revision })
  const omitted = attachment?.pin === "omitted"
  const pinLabel = t(attachment?.pin ? "unpinClause" : "pinClause")
  return <>
    <div className="chat-clause-context" data-attached={attachment ? "" : undefined} data-pin={attachment?.pin}>
      <p className={model ? "document-chat-speaker chat-model-scope" : "document-chat-scope"} title={attachment?.label}>
        {attachment ? <Button type="button" variant="link" size="xs" disabled={disabled}
          aria-label={inspect} title={inspect} className="h-auto min-h-6 max-w-full px-0 text-start whitespace-normal"
          onClick={event => browse({ clause: attachment.id, label: attachment.label, revision: attachment.revision }, event.currentTarget)}>
          <span className="line-clamp-2 min-w-0 wrap-anywhere">{label} · {attachment.label}</span>
          <ArrowUpRight aria-hidden="true" />
        </Button> : label}
      </p>
      {attachment?.pin && <Button type="button" size="sm" variant="ghost" className="chat-clause-toggle" disabled={disabled}
        onClick={() => change({ ...attachment, pin: omitted ? "included" : "omitted" })}>
        {t(omitted ? "includeNow" : "omitOnce")}
      </Button>}
      {attachment && canPin && <Button type="button" size="icon-sm" variant="ghost" disabled={disabled}
        aria-label={pinLabel} title={pinLabel} className={attachment.pin ? "bg-background" : undefined}
        onClick={() => change(omitted ? undefined : { ...attachment, pin: attachment.pin ? undefined : "included" })}>
        {attachment.pin ? <PinOff aria-hidden="true" /> : <Pin aria-hidden="true" />}
      </Button>}
      {attachment ? <Button type="button" size="icon-sm" variant="ghost" disabled={disabled}
        aria-label={t("removeClause")} title={t("removeClause")} onClick={() => change()}>
        <X aria-hidden="true" />
      </Button> : clause && <Button type="button" size="sm" variant="ghost" disabled={disabled}
        title={attach} onClick={() => change({ ...clause, revision })}>
        <Paperclip data-icon="inline-start" aria-hidden="true" />
        <span className="truncate">{attach}</span>
      </Button>}
    </div>
    {omitted && <p className="document-chat-speaker" role="status">{t(model ? "omittedModel" : "omittedLocal")}</p>}
    {!omitted && attachment && latest && (documentPending ? <p role="status">{t("clausePending")}</p> :
      needsClauseChoice(attachment, revision) && <ClauseRevision draft={latest} attachment={attachment}
        revision={revision} disabled={disabled} change={change} />)}
  </>
}
