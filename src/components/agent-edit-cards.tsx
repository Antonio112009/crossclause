// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useRef, useState } from "react"
import { Check, TextSearch, X } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import type { AgentEdit } from "@/lib/agent-edits"
import { proposalExplanationLimit } from "@/lib/clause-proposals"

type Decision = "accepted" | "rejected"
type EditControls = {
  revision: number
  busy: boolean
  canDecide: boolean
  selected: string | undefined
  revealSheet?: () => void
  preview: (edit: AgentEdit | null) => void
  decide: (edit: AgentEdit, status: Decision, reason?: string) => Promise<boolean>
  problem?: { id: string; status: "stale" | "invalid" | "unavailable" | "moved" }
}

export function AgentEditCards({ edits, ...controls }: EditControls & { edits: AgentEdit[] }) {
  const t = useTranslations("agentEdits")
  return edits.map((edit, index) => {
    const id = "agent-edit-" + edit.id
    const number = index + 1
    return <section key={edit.id} id={id} aria-labelledby={id + "-title"} data-agent-edit={edit.id}
      data-status={edit.status} data-selected={controls.selected === edit.id}
      className="mt-2 grid w-full min-w-0 grid-cols-1 gap-2 rounded-lg border border-border bg-background p-2.5 wrap-anywhere data-[selected=true]:border-primary">
      <h4 id={id + "-title"} className="grid gap-0.5 font-semibold">
        <span className="flex flex-wrap justify-between gap-x-2 text-xs text-primary">
          <span>{t("ordinal", { number, total: edits.length })}</span>
          <span>{t(edit.status)}</span>
        </span>
        <bdi>{edit.label}</bdi>
      </h4>
      <dl className="grid grid-cols-1 gap-1">
        <dt className="document-chat-speaker">{t("before")}</dt>
        <dd><del className="whitespace-pre-wrap" dir="auto">{edit.original}</del></dd>
        <dt className="document-chat-speaker">{t("after")}</dt>
        <dd><ins className="bg-(--selection) font-medium whitespace-pre-wrap no-underline" dir="auto">{edit.replacement}</ins></dd>
      </dl>
      <div className="grid grid-cols-1 gap-1 border-t border-border pt-2">
        <p className="document-chat-speaker">{t("judgement")}</p>
        <p><strong>{t("why")}</strong> <bdi className="whitespace-pre-wrap">{edit.reason}</bdi></p>
        <p><strong>{t("effect")}</strong> <bdi className="whitespace-pre-wrap">{edit.expectedEffect}</bdi></p>
      </div>
      {edit.status === "pending"
        ? <EditDecision key={controls.revision} {...controls} edit={edit} number={number} />
        : <div className="document-chat-speaker">
          {edit.proposalNumber !== undefined && <p>{t("proposal", { number: edit.proposalNumber })}</p>}
          {edit.appliedRevision !== undefined && <p>{t("applied", { revision: edit.appliedRevision })}</p>}
        </div>}
    </section>
  })
}

function EditDecision({ edit, number, revision, busy, canDecide, selected, revealSheet, preview, decide, problem }:
  EditControls & { edit: AgentEdit; number: number }) {
  const t = useTranslations("agentEdits")
  const [choice, setChoice] = useState<Decision>()
  const [reason, setReason] = useState("")
  const trigger = useRef<HTMLButtonElement>(null)
  const submitting = useRef(false)
  const active = selected === edit.id
  const issue = problem?.id === edit.id ? problem.status : undefined
  const changed = issue === "moved" || issue === "stale"
  const showing = active && !changed
  const disabled = busy || !canDecide
  const rejecting = choice === "rejected"
  const confirming = choice && active && !disabled && (rejecting || !changed)

  useEffect(() => {
    if (choice && !confirming) setChoice(undefined)
  }, [choice, confirming])

  function review(status: Decision, button: HTMLButtonElement) {
    trigger.current = button
    setChoice(status)
    preview(edit)
  }

  function cancel() {
    setChoice(undefined)
    setReason("")
    preview(null)
    requestAnimationFrame(() => trigger.current?.focus())
  }

  async function submit() {
    if (!confirming || !choice || submitting.current || (rejecting && !reason.trim())) return
    submitting.current = true
    try {
      if (await decide(edit, choice, rejecting ? reason.trim() : undefined)) setChoice(undefined)
    } finally {
      submitting.current = false
    }
  }

  return <>
    {issue && <p role="alert" className="font-medium">{t(issue)}</p>}
    <div hidden={Boolean(confirming)}>
      <div className="flex flex-wrap gap-1.5">
        <Button type="button" size="sm" variant="outline" className="min-h-8 w-full" aria-pressed={showing}
          disabled={disabled || changed} onClick={() => {
            preview(showing ? null : edit)
            if (!showing) revealSheet?.()
          }}>
          <TextSearch data-icon="inline-start" aria-hidden="true" />{t(showing ? "hide" : "show")}
        </Button>
        <Button type="button" size="sm" className="min-h-8 grow" disabled={disabled || changed}
          onClick={event => review("accepted", event.currentTarget)}>
          <Check data-icon="inline-start" aria-hidden="true" />{t("accept")}
        </Button>
        <Button type="button" size="sm" variant="outline" className="min-h-8 grow" disabled={disabled}
          onClick={event => review("rejected", event.currentTarget)}>
          <X data-icon="inline-start" aria-hidden="true" />{t("reject")}
        </Button>
      </div>
    </div>
    {confirming && <form onSubmit={event => { event.preventDefault(); void submit() }}
      onKeyDown={event => {
        if (event.key === "Escape" && !event.nativeEvent.isComposing) {
          event.preventDefault()
          event.stopPropagation()
          cancel()
        }
      }}>
      <fieldset className="flex min-w-0 flex-col gap-2 rounded-lg bg-muted p-2">
        <legend className="float-left w-full font-semibold">{t(rejecting ? "rejectEdit" : "acceptEdit", { number })}</legend>
        <p>{t("clause", { clause: edit.label })}<br />{t("revision", { revision })}</p>
        <p className="text-xs">{t("sharing")}</p>
        {rejecting && <label className="flex min-w-0 flex-col gap-1">
          {t("reason")}
          <textarea required autoFocus rows={3} maxLength={proposalExplanationLimit}
            value={reason} onChange={event => setReason(event.target.value)} />
        </label>}
        <Button type="submit" size="sm" className="min-h-8" disabled={rejecting && !reason.trim()}>
          {t(rejecting ? "confirmRejection" : "confirmAcceptance")}
        </Button>
        <Button type="button" size="sm" variant="ghost" className="min-h-8" autoFocus={!rejecting} onClick={cancel}>
          {t("cancel")}
        </Button>
      </fieldset>
    </form>}
  </>
}
