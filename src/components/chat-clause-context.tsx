// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { Paperclip, Pin, PinOff, X } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import type { ClauseId } from "@/lib/contract"
import type { ResearchTopic } from "@/lib/legal-research"

export type ChatClause = { id: ClauseId; label: string; topic?: ResearchTopic }
export type AttachedClause = ChatClause & { revision: number; pin?: "included" | "omitted" }

// A skipped turn counts only when the answer arrives. Preserve the original source.
export function nextAttachment<T extends AttachedClause>(attachment?: T): T | undefined {
  return attachment?.pin ? { ...attachment, pin: "included" } : undefined
}

// Focus is only a candidate. Local and provider drafts own independent attachments.
export function ChatClauseContext({ clause, attachment, revision, disabled, model, canPin = true, change }: {
  clause?: ChatClause
  attachment?: AttachedClause
  revision: number
  disabled: boolean
  model?: boolean
  canPin?: boolean
  change: (value?: AttachedClause) => void
}) {
  const t = useTranslations("documentChat")
  const provider = useTranslations("modelChat")
  const label = model ? provider("revision", { revision: attachment?.revision ?? revision }) :
    t("revision", { revision: attachment?.revision ?? revision })
  const attach = clause && t("attachClause", { clause: clause.label })
  const omitted = attachment?.pin === "omitted"
  const pinLabel = t(attachment?.pin ? "unpinClause" : "pinClause")
  return <>
    <div className="chat-clause-context" data-attached={attachment ? "" : undefined} data-pin={attachment?.pin}>
      <p className={model ? "document-chat-speaker chat-model-scope" : "document-chat-scope"} title={attachment?.label}>
        {label}{attachment && " · " + attachment.label}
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
    {!model && !omitted && attachment && attachment.revision !== revision &&
      <p role="alert" className="identity-error">{t("outdatedClause", { revision })}</p>}
  </>
}
