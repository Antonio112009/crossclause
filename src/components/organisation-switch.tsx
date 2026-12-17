// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useId, useRef, useState } from "react"
import { ChevronsUpDown, X } from "lucide-react"
import { listSwitchableOrganisations } from "@/app/workspace/actions"
import { Button } from "@/components/ui/button"

type Destination = { id: string; name: string }

function openWorkspace(destination: Destination) {
  window.location.assign(`/workspace/${destination.id}`)
}

export function OrganisationSwitch({ organisationId, organisationName, unsaved, saving, canSave, saveError, save }: {
  organisationId: string
  organisationName: string
  unsaved: boolean
  saving: boolean
  canSave: boolean
  saveError?: string
  save: () => Promise<void>
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const request = useRef(0)
  const heading = useId()
  const [choices, setChoices] = useState<Destination[] | null>()
  const [selected, setSelected] = useState<Destination>()
  const [switchWhenSaved, setSwitchWhenSaved] = useState(false)

  useEffect(() => {
    if (!switchWhenSaved || !selected) return
    if (!unsaved) openWorkspace(selected)
    else if (saveError) setSwitchWhenSaved(false)
  }, [saveError, selected, switchWhenSaved, unsaved])

  async function show() {
    dialog.current?.showModal()
    const id = ++request.current
    setChoices(undefined)
    const items = await listSwitchableOrganisations().catch(() => null)
    if (id === request.current && dialog.current?.open) {
      setChoices(items?.filter(item => item.id !== organisationId) ?? null)
    }
  }

  function select(destination: Destination) {
    if (unsaved) setSelected(destination)
    else openWorkspace(destination)
  }

  function saveAndSwitch() {
    setSwitchWhenSaved(true)
    if (unsaved) void save()
  }

  return <>
    <Button size="sm" variant="ghost" type="button" className="min-w-0 max-w-48" aria-label="Switch organisation"
      aria-haspopup="dialog" title={organisationName} onClick={show}>
      <span className="min-w-0 truncate">{organisationName}</span><ChevronsUpDown aria-hidden="true" />
    </Button>
    <dialog ref={dialog} className="snapshot-dialog contract-commands" aria-labelledby={heading}
      onClose={() => {
        setSelected(undefined)
        setSwitchWhenSaved(false)
      }} onKeyDown={event => { if (event.key === "Escape") event.stopPropagation() }}>
      <header className="snapshot-header">
        <h2 id={heading}>Switch organisation</h2>
        <Button size="icon-sm" variant="ghost" type="button" aria-label="Close organisation switcher"
          onClick={() => dialog.current?.close()}><X /></Button>
      </header>
      {selected ? <div className="snapshot-body identity-form">
        <p>Save your changes before opening <strong>{selected.name}</strong>.</p>
        {saveError && <p className="identity-error" role="status">{saveError}</p>}
        <div className="flex gap-2">
          <Button type="button" variant="outline" onClick={() => dialog.current?.close()}>Return to draft</Button>
          <Button type="button" onClick={saveAndSwitch} disabled={saving || (unsaved && !canSave)}>
            {saving ? "Saving…" : "Save and switch"}
          </Button>
        </div>
      </div> : <div className="contract-command-results">
        {choices?.map(choice => <button key={choice.id} type="button" onClick={() => select(choice)}>{choice.name}</button>)}
        {choices === undefined && <p role="status">Loading organisations…</p>}
        {choices === null && <p role="status">Could not load organisations. Close and reopen this menu to retry.</p>}
        {choices?.length === 0 && <p role="status">No other organisations available.</p>}
      </div>}
    </dialog>
  </>
}
