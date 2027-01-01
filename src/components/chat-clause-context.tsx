// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { Paperclip, X } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import type { ClauseId } from "@/lib/contract"
import type { ResearchTopic } from "@/lib/legal-research"

export type ChatClause = { id: ClauseId; label: string; topic?: ResearchTopic }
export type AttachedClause = ChatClause & { revision: number }

// Focus is only a candidate. Local and provider drafts own independent attachments.
export function ChatClauseContext({ clause, attachment, revision, disabled, model, change }: {
  clause?: ChatClause
  attachment?: AttachedClause
  revision: number
  disabled: boolean
  model?: boolean
  change: (value?: AttachedClause) => void
}) {
  const t = useTranslations("documentChat")
  const provider = useTranslations("modelChat")
  const label = model ? provider("revision", { revision: attachment?.revision ?? revision }) :
    t("revision", { revision: attachment?.revision ?? revision })
  const attach = clause && t("attachClause", { clause: clause.label })
  return <>
    <div className="chat-clause-context" data-attached={attachment ? "" : undefined}>
      <p className={model ? "document-chat-speaker chat-model-scope" : "document-chat-scope"} title={attachment?.label}>
        {label}{attachment && " · " + attachment.label}
      </p>
      {attachment ? <Button type="button" size="icon-sm" variant="ghost" disabled={disabled}
        aria-label={t("removeClause")} title={t("removeClause")} onClick={() => change()}>
        <X aria-hidden="true" />
      </Button> : clause && <Button type="button" size="sm" variant="ghost" disabled={disabled}
        title={attach} onClick={() => change({ ...clause, revision })}>
        <Paperclip data-icon="inline-start" aria-hidden="true" />
        <span className="truncate">{attach}</span>
      </Button>}
    </div>
    {!model && attachment && attachment.revision !== revision &&
      <p role="alert" className="identity-error">{t("outdatedClause", { revision })}</p>}
  </>
}
