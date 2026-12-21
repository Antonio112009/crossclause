// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useId, useState } from "react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { proposalExplanationLimit } from "@/lib/clause-proposals"
import type { ProposalDispositionResult } from "@/server/clause-proposal-dispositions"

type DispositionError = Exclude<ProposalDispositionResult, "saved">

export function ProposalDispositionForm({ number, action }: {
  number: number
  action: (_previous: DispositionError | null, form: FormData) => Promise<DispositionError>
}) {
  const t = useTranslations("clauseProposal")
  const id = useId()
  const [outcome, setOutcome] = useState("withdrawn")
  const [reason, setReason] = useState("")
  const [successor, setSuccessor] = useState("")
  const [result, submit, pending] = useActionState(action, null)

  return <details className="snapshot-signing-form">
    <summary>{t("manageProposal", { number })}</summary>
    <form className="identity-form mt-3 max-w-none" action={submit}>
      <div className="identity-input">
        <label htmlFor={id + "-outcome"}>{t("disposition")}</label>
        <select id={id + "-outcome"} name="outcome" value={outcome} onChange={event => setOutcome(event.target.value)}>
          <option value="withdrawn">{t("withdraw")}</option>
          <option value="superseded">{t("supersede")}</option>
        </select>
      </div>
      {outcome === "superseded" && <div className="identity-input">
        <label htmlFor={id + "-successor"}>{t("successorNumber")}</label>
        <input id={id + "-successor"} name="successor" inputMode="numeric" pattern="[1-9][0-9]{0,9}"
          maxLength={10} value={successor} onChange={event => setSuccessor(event.target.value)} required />
      </div>}
      <div className="identity-input">
        <label htmlFor={id + "-reason"}>{t("reason")}</label>
        <textarea id={id + "-reason"} name="reason" maxLength={proposalExplanationLimit} rows={2} value={reason}
          onChange={event => setReason(event.target.value)} required />
      </div>
      <Button type="submit" disabled={pending}>{t(pending ? "saving" : outcome === "withdrawn" ? "withdraw" : "supersede")}</Button>
      {result && <p className="identity-error" role="alert">
        {t(result === "invalid" ? "invalidDisposition" : result === "conflict" ? "dispositionConflict" : "unavailable")}
      </p>}
    </form>
  </details>
}
