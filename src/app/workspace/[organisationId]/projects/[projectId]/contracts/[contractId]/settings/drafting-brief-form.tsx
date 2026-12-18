// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useState } from "react"
import { Button } from "@/components/ui/button"
import { contractPreparationFields, draftingBriefFieldState, draftingContextFields, paymentTimings, type DraftingBrief, type InapplicableBriefField } from "@/lib/drafting-brief"

const preparationStatus = {
  inapplicable: "Not applicable in this revision",
  recorded: "Recorded in this revision",
  open: "Open in this revision",
} as const

export function DraftingBriefForm({ brief, clientNames, action }: {
  brief: DraftingBrief
  clientNames: string[] | null
  action: (_previous: string | null, form: FormData) => Promise<string | null>
}) {
  const [message, submit, pending] = useActionState(action, null)
  const [otherParty, setOtherParty] = useState(brief.otherParty ?? "")
  const [inapplicable, setInapplicable] = useState(() => new Set(brief.notApplicable))

  function setFieldInapplicable(name: InapplicableBriefField, checked: boolean) {
    setInapplicable(previous => {
      const next = new Set(previous)
      if (checked) next.add(name)
      else next.delete(name)
      return next
    })
  }
  return <form className="identity-form" action={submit}>
    <fieldset disabled={pending}>
      {draftingContextFields.map(({ name, label, limit }) => <div className="identity-input" key={name}>
        <label htmlFor={`brief-${name}`}>{label}</label>
        {name === "otherParty" ? <>
          <input id="brief-otherParty" name={name} value={otherParty} maxLength={limit}
            onChange={event => setOtherParty(event.target.value)} />
          {clientNames === null && <p role="status">Could not load linked client names.</p>}
          {clientNames && clientNames.length > 0 && <>
            <label htmlFor="brief-linked-client">Copy a linked client name</label>
            <select id="brief-linked-client" value="" onChange={event => {
              if (event.currentTarget.value) setOtherParty(event.currentTarget.value)
            }}>
              <option value="">Choose a client name</option>
              {clientNames.map(name => <option key={name}>{name}</option>)}
            </select>
          </>}
        </> : <input id={`brief-${name}`} name={name} defaultValue={brief[name] ?? ""} maxLength={limit} />}
      </div>)}
      <section className="mt-4 grid gap-3" aria-labelledby="preparation-checklist-title">
        <h3 id="preparation-checklist-title">Preparation checklist</h3>
        {contractPreparationFields.map(({ name, label, limit, hint }) => <div className="identity-input" key={name}>
          <div className="flex flex-wrap justify-between gap-2">
            <label htmlFor={`brief-${name}`}>{label}</label>
            <p id={`brief-status-${name}`} className="text-muted-foreground font-normal">
              {preparationStatus[draftingBriefFieldState(brief, name)]}
            </p>
          </div>
          <p id={`brief-hint-${name}`} className="text-muted-foreground font-normal">{hint}</p>
          {name === "paymentTiming" ? <select id={`brief-${name}`} name={name} defaultValue={brief[name] ?? ""}
            aria-describedby={`brief-status-${name} brief-hint-${name}`}>
            <option value="">Open</option>
            {Object.entries(paymentTimings).map(([value, label]) => <option value={value} key={value}>{label}</option>)}
          </select> : <>
            <input id={`brief-${name}`} name={name} defaultValue={brief[name] ?? ""} maxLength={limit}
              disabled={inapplicable.has(name)} aria-describedby={`brief-status-${name} brief-hint-${name}`} />
            <label className="flex items-center gap-2 font-normal">
              <input type="checkbox" name="notApplicable" value={name} checked={inapplicable.has(name)}
                className="size-4" style={{ minHeight: 0, padding: 0 }}
                aria-label={`Mark ${label} as not applicable`}
                onChange={event => setFieldInapplicable(name, event.target.checked)} />
              Not applicable
            </label>
          </>}
        </div>)}
      </section>
      {message && <p className="identity-error" role="alert">{message}</p>}
      <Button type="submit">{pending ? "Saving…" : "Save drafting brief"}</Button>
    </fieldset>
  </form>
}
