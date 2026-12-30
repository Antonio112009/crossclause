// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useState } from "react"
import { useFormatter, useTranslations } from "next-intl"
import { ArrowLeft, ArrowUpRight } from "lucide-react"
import { askModel } from "@/app/workspace/model-question"
import { Button } from "@/components/ui/button"
import { modelFor, type ModelChatOptions, type ModelQuestion, type ModelResult } from "@/lib/model-chat"
import type { AiField, AiPurpose } from "@/lib/ai-policy"

export function ModelQuestionPanel({ options, revision, clause, close }: {
  options: ModelChatOptions
  revision: number
  clause?: { id: string; label: string }
  close: () => void
}) {
  const t = useTranslations("modelChat")
  const format = useFormatter()
  const pounds = (pence: number) => format.number(pence / 100, { style: "currency", currency: "GBP" })
  const [purpose, setPurpose] = useState<AiPurpose>(options.purposes[0])
  const [field, setField] = useState<AiField>("question")
  const [question, setQuestion] = useState("")
  const [pending, setPending] = useState(false)
  const [last, setLast] = useState<{ input: ModelQuestion; result: ModelResult }>()
  const input: ModelQuestion = { question, purpose, field, revision, clause: field === "clause" ? clause?.id : undefined }
  const result = last && last.input.revision === revision && last.input.clause === input.clause ? last.result : undefined
  const { organisationId, projectId, contractId } = options
  async function run(approval?: string) {
    if (pending) return
    setPending(true)
    try {
      const answer = await askModel({ organisationId, projectId, contractId }, input, approval)
      setLast({ input, result: answer })
    } catch {
      setLast({ input, result: { status: approval ? "uncertain" : "unavailable" } })
    } finally {
      setPending(false)
    }
  }
  return <div className="grid min-w-0 gap-3">
    <Button variant="ghost" size="sm" className="justify-self-start" disabled={pending} onClick={close}>
      <ArrowLeft data-icon="inline-start" aria-hidden="true" />{t("back")}
    </Button>
    <div>
      <h3 className="font-semibold">{t("title")}</h3>
      <p className="document-chat-speaker">{t("oneOff")}</p>
    </div>
    <form className="grid min-w-0 gap-3" onSubmit={event => {
      event.preventDefault()
      void run()
    }} onChange={() => setLast(undefined)}>
      <label className="grid gap-1">{t("task")}
        <select value={purpose} disabled={pending} onChange={event => setPurpose(event.target.value as AiPurpose)}>
          {options.purposes.map(item => <option key={item} value={item}>{t(item)}</option>)}
        </select>
      </label>
      <p className="document-chat-speaker">{modelFor(purpose)}</p>
      <label className="grid gap-1">{t("context")}
        <select value={field} disabled={pending} onChange={event => setField(event.target.value as AiField)}>
          {options.fields.map(item => <option key={item} value={item} disabled={item === "clause" && !clause}>{t(item)}</option>)}
        </select>
      </label>
      <p className="document-chat-speaker">{t("revision", { revision })}{field === "clause" && clause && " · " + clause.label}</p>
      <label className="grid gap-1">{t("prompt")}
        <textarea value={question} onChange={event => setQuestion(event.target.value)} disabled={pending}
          rows={4} maxLength={6000} required />
      </label>
      {result?.status !== "preview" && <Button type="submit" variant="outline" disabled={pending || !question.trim() || (field === "clause" && !clause)}>
        {t("preview")}
      </Button>}
    </form>
    {pending ? <p role="status">{t("working")}</p> : result?.status === "preview" ?
      <div className="grid min-w-0 gap-2 rounded-lg border border-border bg-muted p-3">
        <strong>{t("destination")}</strong>
        <code>{result.model}</code>
        <p>{t("volume", { bytes: result.bytes, charge: pounds(result.maxPence) })}</p>
        <p className="document-chat-speaker">{t("estimate", { rate: result.pencePerDollar })}</p>
        <p>{t("retentionHelp")}</p>
        <details>
          <summary className="cursor-pointer font-medium">{t("payload")}</summary>
          <div className="mt-2 grid max-h-64 gap-2 overflow-auto whitespace-pre-wrap rounded-md bg-background p-2">
            <p>{result.instructions}</p><p>{result.input}</p>
          </div>
        </details>
        <Button type="button" className="mt-1" onClick={() => void run(result.approval)}>
          {t("send")}<ArrowUpRight data-icon="inline-end" aria-hidden="true" />
        </Button>
      </div> : result?.status === "answered" ?
        <div className="grid gap-2" role="status">
          <strong>{result.model}</strong>
          <p className="whitespace-pre-wrap">{result.text}</p>
          <p className="document-chat-speaker">{t("usage", {
            input: result.inputTokens, output: result.outputTokens, cost: pounds(result.pence),
          })}</p>
        </div> : result && <p className="identity-error" role="alert">{t(result.status)}</p>}
  </div>
}
