// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useId, useState } from "react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { proposalExplanationLimit, proposalReplacementLimit, type ProposalResult } from "@/lib/clause-proposals"
import { rationaleReferenceLimit, rationaleSourceLimit, rationaleSourceNoteLimit, type RationaleSource } from "@/lib/clause-rationale"
import type { readClauseProposalPassage } from "@/lib/contract"

type Passage = NonNullable<ReturnType<typeof readClauseProposalPassage>>
type FormStatus = Exclude<ProposalResult["status"], "saved"> | "answerChanged"

export function ProposalWording({ passage, replacement }: { passage: Passage; replacement?: string }) {
  const t = useTranslations("clauseProposal")
  return <dl className="space-y-3">
    <div><dt className="font-medium">{t("original")}</dt>
      <dd className="whitespace-pre-wrap break-words">{passage.before}
        {replacement ? <del className="rounded-sm bg-red-500/15">{passage.quote}</del> : <mark className="rounded-sm bg-amber-500/20 text-inherit">{passage.quote}</mark>}
        {passage.after}</dd></div>
    {replacement && <div><dt className="font-medium">{t("proposed")}</dt>
      <dd className="whitespace-pre-wrap break-words">{passage.before}
        <ins className="rounded-sm bg-emerald-500/15">{replacement}</ins>{passage.after}</dd></div>}
  </dl>
}

export function ProposalForm({ action, passage, initialReason = "" }: {
  action: (_previous: FormStatus | null, form: FormData) => Promise<FormStatus>
  passage: Passage
  initialReason?: string
}) {
  const t = useTranslations("clauseProposal")
  const rationale = useTranslations("clauseRationale")
  const prefix = useId()
  const [result, submit, pending] = useActionState(action, null)
  const [replacement, setReplacement] = useState("")
  const [explanations, setExplanations] = useState({ reason: initialReason, expectedEffect: "", scenario: "" })
  const blankSource = { reference: "", note: "" }
  const [sources, setSources] = useState<RationaleSource[]>([blankSource])

  return <form className="identity-form mt-3 max-w-none" action={submit}>
    <ProposalWording passage={passage} replacement={replacement} />
    <div className="identity-input">
      <label htmlFor={prefix + "-replacement"}>{t("replacement")}</label>
      <input id={prefix + "-replacement"} name="replacement" maxLength={proposalReplacementLimit}
        value={replacement} onChange={event => setReplacement(event.target.value)} required />
    </div>
    {(["reason", "expectedEffect", "scenario"] as const).map(field => <div className="identity-input" key={field}>
      <label htmlFor={prefix + "-" + field}>{t(field)}</label>
      <textarea id={prefix + "-" + field} name={field} rows={2}
        maxLength={proposalExplanationLimit} required={field !== "scenario"} value={explanations[field]}
        onChange={event => setExplanations(current => ({ ...current, [field]: event.target.value }))} />
    </div>)}
    <details className="snapshot-signing-form">
      <summary>{rationale("sourcesOptional")}</summary>
      {sources.map((source, index) => <fieldset key={index} className="mt-3 space-y-3">
        <legend className="font-medium">{rationale("source", { number: index + 1 })}</legend>
        {(["reference", "note"] as const).map(field => <div className="identity-input" key={field}>
          <label htmlFor={`${prefix}-${field}-${index}`}>{rationale(field)}</label>
          <input id={`${prefix}-${field}-${index}`} name={field === "note" ? "sourceNote" : field} value={source[field]}
            maxLength={field === "reference" ? rationaleReferenceLimit : rationaleSourceNoteLimit}
            onChange={event => setSources(current => current.map((item, position) =>
              index === position ? { ...item, [field]: event.target.value } : item))} />
        </div>)}
      </fieldset>)}
      {sources.length < rationaleSourceLimit && <Button type="button" className="mt-3" variant="outline"
        onClick={() => setSources(current => [...current, blankSource])}>{rationale("addSource")}</Button>}
    </details>
    <Button type="submit" disabled={pending}>{t(pending ? "saving" : "save")}</Button>
    {result && <p className="identity-error" role="alert">{t(result)}</p>}
  </form>
}
