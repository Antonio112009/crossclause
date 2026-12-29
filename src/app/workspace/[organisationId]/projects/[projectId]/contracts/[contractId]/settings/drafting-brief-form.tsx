// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useTranslations } from "next-intl"
import { useActionState, useState } from "react"
import { Button } from "@/components/ui/button"
import { contractPreparationFields, draftingBriefFieldState, draftingContextFields, paymentTimings, type DraftingBrief, type InapplicableBriefField } from "@/lib/drafting-brief"

const paymentTimingOptions = Object.keys(paymentTimings) as (keyof typeof paymentTimings)[]

export function DraftingBriefForm({ brief, clientNames, action }: {
  brief: DraftingBrief
  clientNames: string[] | null
  action: (_previous: string | null, form: FormData) => Promise<string | null>
}) {
  const t = useTranslations("contractSettings")
  const text = useTranslations("draftingBrief")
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
      {draftingContextFields.map(({ name, limit }) => <div className="identity-input" key={name}>
        <label htmlFor={`brief-${name}`}>{text(`fields.${name}`)}</label>
        {name === "otherParty" ? <>
          <input id="brief-otherParty" name={name} value={otherParty} maxLength={limit}
            onChange={event => setOtherParty(event.target.value)} />
          {clientNames === null && <p role="status">{t("clientNamesUnavailable")}</p>}
          {clientNames && clientNames.length > 0 && <>
            <label htmlFor="brief-linked-client">{t("copyClientName")}</label>
            <select id="brief-linked-client" value="" onChange={event => {
              if (event.currentTarget.value) setOtherParty(event.currentTarget.value)
            }}>
              <option value="">{t("chooseClientName")}</option>
              {clientNames.map(name => <option key={name}>{name}</option>)}
            </select>
          </>}
        </> : <input id={`brief-${name}`} name={name} defaultValue={brief[name] ?? ""} maxLength={limit} />}
      </div>)}
      <section className="mt-4 grid gap-3" aria-labelledby="preparation-checklist-title">
        <h3 id="preparation-checklist-title">{t("checklist")}</h3>
        {contractPreparationFields.map(({ name, limit }) => <div className="identity-input" key={name}>
          <div className="flex flex-wrap justify-between gap-2">
            <label htmlFor={`brief-${name}`}>{text(`fields.${name}`)}</label>
            <p id={`brief-status-${name}`} className="text-muted-foreground font-normal">
              {t(`fieldStatuses.${draftingBriefFieldState(brief, name)}`)}
            </p>
          </div>
          <p id={`brief-hint-${name}`} className="text-muted-foreground font-normal">{text(`help.${name}`)}</p>
          {name === "paymentTiming" ? <select id={`brief-${name}`} name={name} defaultValue={brief[name] ?? ""}
            aria-describedby={`brief-status-${name} brief-hint-${name}`}>
            <option value="">{text("statuses.open")}</option>
            {paymentTimingOptions.map(value => <option value={value} key={value}>{text(`paymentTimings.${value}`)}</option>)}
          </select> : <>
            <input id={`brief-${name}`} name={name} defaultValue={brief[name] ?? ""} maxLength={limit}
              disabled={inapplicable.has(name)} aria-describedby={`brief-status-${name} brief-hint-${name}`} />
            <label className="flex items-center gap-2 font-normal">
              <input type="checkbox" name="notApplicable" value={name} checked={inapplicable.has(name)}
                className="size-4" style={{ minHeight: 0, padding: 0 }}
                aria-label={t("markInapplicable", { field: text(`fields.${name}`) })}
                onChange={event => setFieldInapplicable(name, event.target.checked)} />
              {text("statuses.inapplicable")}
            </label>
          </>}
        </div>)}
      </section>
      {message && <p className="identity-error" role="alert">{message}</p>}
      <Button type="submit">{t(pending ? "saving" : "saveBrief")}</Button>
    </fieldset>
  </form>
}
