// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useEffect, useId, useRef, useState } from "react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { useContractDrop } from "./folder-drag"

export function MoveContractForm({ contract, destinations, source, action }: {
  source: string
  contract: string
  destinations: { id: string; path: string }[]
  action: (_previous: string | null, form: FormData) => Promise<string | null>
}) {
  const t = useTranslations("folderMove")
  const field = useId()
  const [selected, setSelected] = useState("")
  const [message, submit, pending] = useActionState(action, null)
  const destination = destinations.find(option => option.id !== source && option.id === selected)
  const drop = useContractDrop(contract)
  const usedDrop = useRef<typeof drop>(null)
  const details = useRef<HTMLDetailsElement>(null)
  const summary = useRef<HTMLElement>(null)
  const select = useRef<HTMLSelectElement>(null)

  useEffect(() => {
    if (!drop || drop.folder === source || drop === usedDrop.current || !destinations.some(option => option.id === drop.folder)) return
    usedDrop.current = drop
    setSelected(drop.folder)
    if (details.current) details.current.open = true
    select.current?.focus()
  }, [destinations, drop, source])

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
          <label htmlFor={field}>{t("folder")}</label>
          <select ref={select} id={field} name="folder" value={selected} onChange={event => setSelected(event.currentTarget.value)} required>
            <option value="" disabled>{t("choose")}</option>
            {destinations.map(option => option.id !== source && <option key={option.id} value={option.id}>{option.path}</option>)}
          </select>
        </div>
        {destination && <p>{t("destination", { path: destination.path })}</p>}
        <div className="folder-move-actions">
          <Button type="submit" disabled={!destination}>{t(pending ? "moving" : "confirm")}</Button>
          <Button type="button" variant="ghost" onClick={cancel}>{t("cancel")}</Button>
        </div>
      </fieldset>
      {message && <p className="identity-error" role="alert">{message}</p>}
    </form>
  </details>
}
