// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useEffect, useRef, useState, type ReactNode } from "react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { ProposalImpact } from "@/components/proposal-impact"
import { proposalExplanationLimit } from "@/lib/clause-proposals"
import type { DecisionFormState } from "./decisions"

export function ProposalDecisionFields({ id, number }: { id: string; number: number }) {
  const t = useTranslations("clauseProposal")
  const [decision, setDecision] = useState("")
  const [reason, setReason] = useState("")
  return <div className="identity-input">
    <label htmlFor={"decision-" + id}>{t("decisionFor", { number })}</label>
    <select name={"decision." + id} id={"decision-" + id} value={decision} onChange={event => setDecision(event.target.value)}>
      <option value="">{t("skip")}</option>
      <option value="accepted">{t("accept")}</option>
      <option value="held">{t("hold")}</option>
      <option value="rejected">{t("reject")}</option>
    </select>
    {decision === "rejected" && <>
      <label htmlFor={"rejection-" + id}>{t("rejectionReason")}</label>
      <textarea name={"reason." + id} id={"rejection-" + id} maxLength={proposalExplanationLimit} required rows={2}
        value={reason} onChange={event => setReason(event.target.value)} />
    </>}
  </div>
}

export function ProposalDecisionForm({ action, children }: {
  action: (_previous: DecisionFormState, form: FormData) => Promise<DecisionFormState>
  children: ReactNode
}) {
  const t = useTranslations("clauseProposal")
  const [result, submit, pending] = useActionState(action, null)
  const [dismissed, setDismissed] = useState<DecisionFormState>(null)
  const confirmation = useRef<HTMLHeadingElement>(null)
  const preview = result?.status === "ready" && result !== dismissed ? result : null
  useEffect(() => {
    if (preview) confirmation.current?.focus()
  }, [preview])
  return <form className="identity-form mt-3 max-w-none" action={submit}>
    <fieldset hidden={!!preview} disabled={pending || !!preview}>{children}
      <Button type="submit" name="intent" value="review">{t("reviewSelections")}</Button>
    </fieldset>
    {preview && <section aria-labelledby="confirm-proposal-decisions">
      <h3 ref={confirmation} tabIndex={-1} id="confirm-proposal-decisions">{t("confirmHeading")}</h3>
      <ol className="clause-note-list">
        {preview.choices.map(({ id, number, title, status, reason, original, replacement }) => <li className="clause-note" key={id}>
          <div className="clause-note-heading"><strong>{t("number", { number })} · {title}</strong><span>{t(status)}</span></div>
          {status === "accepted" && <p className="whitespace-pre-wrap break-words"><del>{original}</del> <ins>{replacement}</ins></p>}
          {reason && <p className="clause-note-body">{reason}</p>}
        </li>)}
      </ol>
      <ProposalImpact edits={preview.choices.filter(choice => choice.status === "accepted")} />
      <div className="mt-4 flex flex-wrap gap-3">
        <Button type="button" variant="outline" disabled={pending} onClick={() => setDismissed(preview)}>{t("editSelections")}</Button>
        <Button type="submit" disabled={pending} name="intent" value="confirm">{t(pending ? "saving" : "confirm")}</Button>
      </div>
    </section>}
    {result && result.status !== "ready" && <div className="identity-error" role="alert">
      {result.status === "conflict" ? <>
        {result.changed.length > 0 && <p>{t("decisionConflict", { numbers: result.changed.join(", ") })}</p>}
        {result.overlapping.length > 0 && <p>{t("overlap", { numbers: result.overlapping.join(", ") })}</p>}
      </> : <p>{t(result.status === "invalid" ? "invalidDecision" : result.status)}</p>}
    </div>}
  </form>
}
