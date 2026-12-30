// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useRef, useState } from "react"
import { useFormatter, useTranslations } from "next-intl"
import { ArrowLeft, ArrowUp, ArrowUpRight, ChevronDown, ListChecks, SlidersHorizontal } from "lucide-react"
import { askModel } from "@/app/workspace/model-question"
import { Button } from "@/components/ui/button"
import type { Conversation } from "@/lib/document-conversation"
import { depthFor, modelFor, reasoningDepths, type ReasoningDepth, type ModelChatOptions, type ModelQuestion, type ModelResult } from "@/lib/model-chat"
import type { AiPurpose } from "@/lib/ai-policy"

export type ModelDraft = Pick<ModelQuestion, "question" | "purpose" | "field" | "route" | "depth" | "agent">

export function ModelQuestionPanel({ options, revision, clause, conversation, saved, resumed, draft, update, complete, pending, setPending, close }: {
  options: ModelChatOptions
  revision: number
  clause?: { id: string; label: string }
  conversation: string
  saved: boolean
  resumed: boolean
  draft: ModelDraft
  update: (draft: ModelDraft) => void
  complete: (conversation: Conversation) => void
  pending: boolean
  setPending: (value: boolean) => void
  close: () => void
}) {
  const t = useTranslations("modelChat")
  const chat = useTranslations("documentChat")
  const format = useFormatter()
  const pounds = (pence: number) => format.number(pence / 100, { style: "currency", currency: "GBP" })
  const { purpose, field, question, agent } = draft
  const agentField = options.fields.includes("clause") && clause ? "clause" : options.fields.includes("document") ? "document" : null
  const canSuggest = options.purposes.includes("drafting") && agentField
  const blocked = agent && (!saved || field === "question")
  const preset = modelFor(purpose, options.routes)
  const available = options.models.filter(model => model.id === preset || options.routes?.choices?.includes(model.id))
  const selected = available.find(model => model.id === (draft.route ?? preset))
  const defaultDepth = depthFor(purpose, options.routes)
  const depth = draft.depth ?? defaultDepth
  const [expanded, setExpanded] = useState(!resumed && !agent)
  const preview = useRef<HTMLDivElement>(null)
  const active = useRef(true)
  useEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])
  const [includeHistory, setIncludeHistory] = useState(false)
  const [last, setLast] = useState<{ input: ModelQuestion; result: ModelResult }>()
  const input: ModelQuestion = {
    ...draft, route: selected?.id, depth, conversation, includeHistory, revision, clause: field === "clause" ? clause?.id : undefined,
  }
  const result = !blocked && last && last.input.revision === revision && last.input.clause === input.clause ? last.result : undefined
  const { organisationId, projectId, contractId } = options
  async function run(approval?: string) {
    if (pending || !selected || blocked) return
    setPending(true)
    try {
      const answer = await askModel({ organisationId, projectId, contractId }, input, approval)
      if (!active.current) return
      if (answer.status === "answered") {
        setIncludeHistory(false)
        setLast(undefined)
        setExpanded(false)
        complete(answer.conversation)
      } else {
        setLast({ input, result: answer })
        if (answer.status === "preview") requestAnimationFrame(() => preview.current?.scrollIntoView({ block: "nearest" }))
      }
    } catch {
      if (active.current) setLast({ input, result: { status: approval ? "uncertain" : "unavailable" } })
    } finally {
      if (active.current) setPending(false)
    }
  }
  return <div className="chat-model">
    <div className="chat-model-actions">
      <Button variant="ghost" size="icon-sm" aria-label={t("back")} title={t("back")} disabled={pending} onClick={close}>
        <ArrowLeft aria-hidden="true" />
      </Button>
      {(canSuggest || agent) && <Button type="button" className="model-agent-toggle" variant="outline" size="sm"
        aria-pressed={Boolean(agent)} disabled={pending || (!saved && !agent)}
        onClick={() => {
          setLast(undefined)
          setIncludeHistory(false)
          setExpanded(Boolean(agent))
          update({ ...draft, agent: !agent, purpose: "drafting", route: undefined, depth: undefined,
            field: agent ? "question" : agentField ?? "question" })
        }}>
        <ListChecks data-icon="inline-start" aria-hidden="true" />{t("agent")}
      </Button>}
    </div>
    {agent && <p className="document-chat-speaker" role="status">{t(saved ? "agentHelp" : "saveFirst")}</p>}
    {!resumed && <p className="document-chat-speaker">{t("privateHistory")}</p>}
    <form className="chat-model-question" onSubmit={event => {
      event.preventDefault()
      void run()
    }} onChange={() => setLast(undefined)}>
      <button type="button" disabled={pending} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}
        className="flex min-w-0 cursor-pointer items-center gap-2 rounded-lg border border-border bg-muted p-2 text-left hover:border-primary">
        <SlidersHorizontal className="size-4 shrink-0 text-primary" aria-hidden="true" />
        <span className="grid min-w-0 flex-1">
          <span className="font-semibold">{selected ? selected.provider + " · " + selected.model : t("missingModel")}</span>
          <span className="document-chat-speaker">{agent ? t("agent") : t(purpose)} · {t(depth)}</span>
        </span>
        <ChevronDown className={expanded ? "size-4 rotate-180" : "size-4"} aria-hidden="true" />
      </button>
      <div hidden={!expanded} className="grid min-w-0 gap-2">
        <label className="grid gap-1">{t("task")}
          <select value={purpose} disabled={pending} onChange={event => {
            setIncludeHistory(false)
            update({ ...draft, agent: false, purpose: event.target.value as AiPurpose, route: undefined, depth: undefined })
          }}>
            {options.purposes.map(item => <option key={item} value={item}>{t(item)}</option>)}
          </select>
        </label>
        <label className="grid gap-1">{t("model")}
          <select name="route" value={draft.route ?? ""} disabled={pending} onChange={event => {
            const route = event.target.value || undefined
            const target = available.find(item => item.id === (route ?? preset))
            setIncludeHistory(false)
            update({ ...draft, route, depth: target?.reasoning ? undefined : "auto" })
          }}>
            {!available.some(item => item.id === preset) && <option value="" disabled>{t("missingModel")}</option>}
            {available.map(item => <option key={item.id} value={item.id === preset ? "" : item.id}>
              {item.provider} · {item.model}{item.id === preset ? " · " + t("preset") : ""}
            </option>)}
          </select>
        </label>
        <label className="grid gap-1">{t("depth")}
          <select name="depth" value={depth} disabled={pending || !selected?.reasoning}
            onChange={event => update({ ...draft, depth: event.target.value as ReasoningDepth })}>
            {reasoningDepths.map(level => <option key={level} value={level}>
              {t(level)}{level === defaultDepth ? " · " + t("preset") : ""}
            </option>)}
          </select>
        </label>
        {(draft.route || draft.depth !== undefined) && <Button variant="ghost" type="button" size="sm" disabled={pending}
          onClick={() => {
            setIncludeHistory(false)
            setLast(undefined)
            update({ ...draft, route: undefined, depth: undefined })
          }}>{t("reset")}</Button>}
      </div>
      <div hidden={!expanded && !agent}>
        <label className="grid gap-1">{t("context")}
          <select value={field} disabled={pending} onChange={event => update({ ...draft, field: event.target.value as ModelQuestion["field"] })}>
            {options.fields.filter(item => item !== "history" && !(agent && item === "question")).map(item =>
              <option key={item} value={item} disabled={item === "clause" && !clause}>{t(item)}</option>)}
          </select>
        </label>
      </div>
      <p className="document-chat-speaker">{!expanded && !agent && t(field) + " · "}{t("revision", { revision })}{field === "clause" && clause && " · " + clause.label}</p>
      {options.fields.includes("history") && <label className="flex items-start gap-2">
        <input type="checkbox" className="size-4 shrink-0 accent-primary" disabled={pending} checked={includeHistory} onChange={event => setIncludeHistory(event.target.checked)} />
        <span>{t("includeHistory")}{(expanded || includeHistory) && <small className="document-chat-speaker block">{t("historyHelp")}</small>}</span>
      </label>}
      <div className="chat-model-input" data-compact={resumed && !expanded}>
        <label className="grid min-w-0 gap-1">
          <span className="sr-only">{t("prompt")}</span>
          <textarea placeholder={agent ? t("agentPrompt") : resumed ? chat("followUp") : t("prompt")}
            value={question} onChange={event => update({ ...draft, question: event.target.value })} disabled={pending}
            rows={resumed ? 2 : 3} maxLength={6000} required />
        </label>
        {result?.status !== "preview" && <Button type="submit" size={resumed && !expanded ? "icon" : "default"}
          aria-label={t("preview")} title={t("preview")}
          disabled={pending || blocked || !selected || (!selected.reasoning && depth !== "auto") || !question.trim() || (field === "clause" && !clause)}>
          {resumed && !expanded ? <ArrowUp aria-hidden="true" /> : t("preview")}
        </Button>}
      </div>
    </form>
    {pending ? <p role="status">{t("working")}</p> : result?.status === "preview" ?
      <div ref={preview} className="grid min-w-0 gap-2 rounded-lg border border-border bg-muted p-3">
        <strong>{t("destination", { origin: result.origin })}</strong>
        <code>{result.model} · {t(result.depth)}</code>
        {agent && <p className="font-medium">{t("agentPreview")}</p>}
        <p>{t("volume", { bytes: result.bytes, charge: pounds(result.maxPence) })}</p>
        {includeHistory && <p>{t("historyCount", { count: result.historyCount })}</p>}
        <p className="document-chat-speaker">{t("estimate", { rate: result.pencePerDollar })}</p>
        <p>{selected?.id.startsWith("compatible-") ? t("providerRetention", { days: selected.retentionDays }) : t("retentionHelp")}</p>
        <details>
          <summary className="cursor-pointer font-medium">{t("payload")}</summary>
          <div className="mt-2 grid max-h-64 gap-2 overflow-auto whitespace-pre-wrap rounded-md bg-background p-2">
            <p>{result.instructions}</p><p>{result.input}</p>
          </div>
        </details>
        <Button type="button" className="mt-1 h-auto min-h-9 min-w-0 whitespace-normal wrap-anywhere" onClick={() => void run(result.approval)}>
          {t("send", { provider: result.provider })}<ArrowUpRight data-icon="inline-end" aria-hidden="true" />
        </Button>
      </div> : result && result.status !== "answered" && <p className="identity-error" role="alert">{t(result.status)}</p>}
  </div>
}
