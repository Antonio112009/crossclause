// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useTranslations } from "next-intl"
import { useActionState, useEffect, useId, useRef, useState } from "react"
import { Button } from "@/components/ui/button"
import { useContractDrop } from "./folder-drag"

export function MoveContractForm({ contract, destinations, action }: {
  contract: string
  destinations: { id: string; path: string }[]
  action: (_previous: string | null, form: FormData) => Promise<string | null>
}) {
  const t = useTranslations("projectFolders")
  const field = useId()
  const [selected, setSelected] = useState("")
  const [message, submit, pending] = useActionState(action, null)
  const destination = destinations.find(option => option.id === selected)
  const drop = useContractDrop(contract)
  const usedDrop = useRef<typeof drop>(null)
  const details = useRef<HTMLDetailsElement>(null)
  const summary = useRef<HTMLElement>(null)
  const select = useRef<HTMLSelectElement>(null)

  useEffect(() => {
    if (!drop || drop === usedDrop.current || !destinations.some(option => option.id === drop.folder)) return
    usedDrop.current = drop
    setSelected(drop.folder)
    if (details.current) details.current.open = true
    select.current?.focus()
  }, [destinations, drop])

  function cancel() {
    setSelected("")
    if (details.current) details.current.open = false
    summary.current?.focus()
  }


  return <details ref={details} className="folder-move-form">
    <summary ref={summary}>{t("move")}</summary>
    <form className="identity-form" action={submit}>
      <fieldset disabled={pending}>
        <div className="identity-input">
          <label htmlFor={field}>{t("destinationFolder")}</label>
          <select ref={select} id={field} name="folder" value={selected} onChange={event => setSelected(event.currentTarget.value)} required>
            <option value="" disabled>{t("chooseDestination")}</option>
            {destinations.map(option => <option key={option.id} value={option.id}>{option.path}</option>)}
          </select>
        </div>
        {destination && <p>{t("destination", { path: destination.path })}</p>}
        <div className="folder-move-actions">
          <Button type="submit" disabled={!destination}>{t(pending ? "moving" : "moveContract")}</Button>
          <Button type="button" variant="ghost" onClick={cancel}>{t("cancel")}</Button>
        </div>
      </fieldset>
      {message && <p className="identity-error" role="alert">{message}</p>}
    </form>
  </details>
}
