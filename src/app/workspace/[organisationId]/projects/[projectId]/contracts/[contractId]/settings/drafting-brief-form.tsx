// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState } from "react"
import { Button } from "@/components/ui/button"
import { contractPreparationFields, draftingContextFields, paymentTimings, type DraftingBrief } from "@/lib/drafting-brief"

export function DraftingBriefForm({ brief, action }: {
  brief: DraftingBrief
  action: (_previous: string | null, form: FormData) => Promise<string | null>
}) {
  const [message, submit, pending] = useActionState(action, null)
  return <form className="identity-form" action={submit}>
    <fieldset disabled={pending}>
      {draftingContextFields.map(({ name, label, limit }) => <div className="identity-input" key={name}>
        <label htmlFor={`brief-${name}`}>{label}</label>
        <input id={`brief-${name}`} name={name} defaultValue={brief[name] ?? ""} maxLength={limit} />
      </div>)}
      <section className="mt-4 grid gap-3" aria-labelledby="preparation-checklist-title">
        <h3 id="preparation-checklist-title">Preparation checklist</h3>
        {contractPreparationFields.map(({ name, label, limit, hint }) => <div className="identity-input" key={name}>
          <div className="flex flex-wrap justify-between gap-2">
            <label htmlFor={`brief-${name}`}>{label}</label>
            <p id={`brief-status-${name}`} className="text-muted-foreground font-normal">
              {brief[name] ? "Recorded in this revision" : "Open in this revision"}
            </p>
          </div>
          <p id={`brief-hint-${name}`} className="text-muted-foreground font-normal">{hint}</p>
          {name === "paymentTiming" ? <select id={`brief-${name}`} name={name} defaultValue={brief[name] ?? ""}
            aria-describedby={`brief-status-${name} brief-hint-${name}`}>
            <option value="">Open</option>
            {Object.entries(paymentTimings).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
          </select> : <input id={`brief-${name}`} name={name} defaultValue={brief[name] ?? ""} maxLength={limit}
            aria-describedby={`brief-status-${name} brief-hint-${name}`} />}
        </div>)}
      </section>
      {message && <p className="identity-error" role="alert">{message}</p>}
      <Button type="submit">{pending ? "Saving…" : "Save drafting brief"}</Button>
    </fieldset>
  </form>
}
