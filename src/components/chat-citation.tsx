// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useLayoutEffect, useRef, useState, type RefObject } from "react"
import { useTranslations } from "next-intl"
import { LoaderCircle, Paperclip } from "lucide-react"
import { Button } from "@/components/ui/button"
import { chatClauseLimit } from "@/lib/chat-clauses"
import { quoteLimit, rangeKey } from "@/lib/chat-quotes"
import type { OrderedDraft } from "@/lib/contract"
import type { ChatPassage, ResolvedCitation } from "@/lib/document-conversation"
import { appendClause, type ClauseSet } from "./chat-clause-context"
import type { DocumentChatSource } from "./document-chat"
import type { ModelDraft } from "./model-question"
import type { QuoteSet } from "./chat-quotes"

export type ChatSelection = { attachment: ClauseSet } | { passages: Omit<QuoteSet, "destination"> }
export type ModelCitationTarget = (selection: ChatSelection) => HTMLTextAreaElement | undefined

function matches(passage: ChatPassage, result: ResolvedCitation) {
  if (result.clause !== passage.clause || result.revision !== passage.revision) return false
  return passage.range ? result.kind === "quote" && passage.range.from === result.range.from && passage.range.to === result.range.to :
    result.kind === "clause"
}

export function useCitationLookup({ source, conversation, revision, document, available, attachment, passages, model, prompt, local }: {
  source: DocumentChatSource
  conversation?: string
  revision: number
  document: OrderedDraft
  available: boolean
  attachment?: ClauseSet
  passages?: QuoteSet
  model?: ModelDraft
  prompt: RefObject<HTMLTextAreaElement | null>
  local: (selection: ChatSelection) => void
}) {
  const t = useTranslations("documentChat")
  const editor = useTranslations("contractEditor")
  const modelTarget = useRef<ModelCitationTarget>(null)
  const controller = useRef<AbortController>(null)
  const [status, setStatus] = useState<{ passage: ChatPassage; error?: string }>()
  const loading = !!status && !status.error
  const usingModel = !!model
  // Typing is independent of the lookup. Any change to its destination or
  // source selection invalidates it, even if the user immediately comes back.
  useLayoutEffect(() => {
    function cancel() {
      controller.current?.abort()
      controller.current = null
      setStatus(undefined)
    }
    window.addEventListener("pagehide", cancel)
    return () => {
      window.removeEventListener("pagehide", cancel)
      cancel()
    }
  }, [source, conversation, revision, available, attachment, passages, usingModel, model?.purpose, model?.route, model?.field])

  function conflict(passage: ChatPassage) {
    const existing = attachment ?? passages
    if (existing && existing.revision !== passage.revision) return t("citationRevision")
    if (passage.range) {
      if (attachment) return t("quoteScopeConflict")
      const key = rangeKey({ clause: passage.clause, ...passage.range })
      if (passages?.items.some(item => rangeKey(item) === key)) return t("quoteDuplicate")
      if (passages && passages.items.length >= quoteLimit) return t("quoteLimit")
    } else {
      if (passages) return t("citationQuotes")
      if (attachment?.items.some(item => item.id === passage.clause)) return t("picker.already")
      if (attachment && attachment.items.length >= chatClauseLimit) return t("picker.limit", { count: chatClauseLimit })
    }
  }

  async function attach(answer: string, passage: ChatPassage, index: number) {
    if (!available || !conversation || controller.current) return
    const error = conflict(passage)
    if (error) return setStatus({ passage, error })
    const request = new AbortController()
    controller.current = request
    setStatus({ passage })
    try {
      const result = await source.citation({ conversation, id: answer.replace(/-answer$/, ""), index, quoteHead: revision }, request.signal)
      if (request.signal.aborted) return
      if (!matches(passage, result)) throw Error("citation_mismatch")
      const selection: ChatSelection = result.kind === "quote" ? {
        passages: { revision: result.revision, wordingSize: usingModel ? result.wordingSize : undefined, items: [...passages?.items ?? [], {
          clause: result.clause, ...result.range, label: result.label, text: result.text,
          basis: result.revision === revision ? document.clauses[result.clause] : undefined,
        }] },
      } : {
        attachment: {
          ...appendClause(attachment, { id: result.clause, label: editor("clause", { number: result.number }) + " · " + result.heading }, result.revision),
          retainedAt: undefined, total: usingModel ? result.total : undefined,
        },
      }
      const target = usingModel ? modelTarget.current?.(selection) : prompt.current
      if (!target) return setStatus({ passage, error: t("citationDestination") })
      if (!usingModel) local(selection)
      setStatus(undefined)
      target.focus()
    } catch {
      if (!request.signal.aborted) setStatus({ passage, error: t("citationFailed") })
    } finally {
      if (controller.current === request) controller.current = null
    }
  }

  function control(answer: string, passage: ChatPassage, index: number) {
    if (!available) return null
    const label = t(passage.range ? "attachCitedQuote" : "attachCitedClause")
    const selected = status?.passage === passage
    return <>
      <Button type="button" size="icon-sm" variant="ghost" className="min-h-8 shrink-0" disabled={loading}
        aria-label={label} title={label} aria-busy={selected && loading} onClick={() => void attach(answer, passage, index)}>
        {selected && loading ? <LoaderCircle className="motion-safe:animate-spin" aria-hidden="true" /> : <Paperclip aria-hidden="true" />}
      </Button>
      {selected && status.error && <p className="col-span-2 document-chat-speaker" role="alert">{status.error}</p>}
    </>
  }
  return { control, loading, modelTarget }
}
