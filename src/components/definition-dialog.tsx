// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useId, useRef, useState, type FormEvent } from "react"
import type { Editor } from "@tiptap/react"
import type { Node as ProseMirrorNode } from "@tiptap/pm/model"
import { X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { clauseParagraphEnd, insertClauseDefinition, referenceWordingLimit } from "@/lib/contract"
import { noteLength } from "@/lib/clause-notes"

export type DefinitionLocation = { position: number; document: ProseMirrorNode }

export function DefinitionDialog({ editor, location, onClose }: {
  editor: Editor
  location: DefinitionLocation
  onClose: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const term = useId()
  const meaning = useId()
  const [error, setError] = useState("")

  useEffect(() => {
    if (dialog.current && !dialog.current.open) dialog.current.showModal()
  }, [])

  function insert(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editor.isEditable || !editor.state.doc.eq(location.document)) {
      setError("The clause changed. Reopen this dialogue at the intended place.")
      return
    }
    editor.commands.setTextSelection(location.position)
    if (clauseParagraphEnd(editor.state.selection) === undefined) {
      setError("Choose a caret in a clause paragraph.")
      return
    }
    const form = new FormData(event.currentTarget)
    const term = String(form.get("term") ?? "")
    const meaning = String(form.get("meaning") ?? "")
    if (!insertClauseDefinition(editor, `clause-${crypto.randomUUID()}`, term, meaning)) {
      setError("Enter a term and its meaning.")
      return
    }
    dialog.current?.close()
    editor.view.focus()
  }

  return <dialog ref={dialog} className="snapshot-dialog contract-commands" aria-labelledby={heading} onClose={onClose}
    onKeyDown={event => { if (event.key === "Escape") event.stopPropagation() }}>
    <header className="snapshot-header">
      <h2 id={heading}>Create a definition</h2>
      <Button size="icon-sm" variant="ghost" type="button" aria-label="Close definition" onClick={() => dialog.current?.close()}><X /></Button>
    </header>
    <form className="snapshot-body identity-form" onSubmit={insert}>
      <p>The meaning goes in a new clause after this one. The term links to it from the caret.</p>
      <div className="identity-input">
        <label htmlFor={term}>Term or abbreviation</label>
        <input id={term} name="term" autoFocus autoComplete="off" maxLength={referenceWordingLimit} required />
      </div>
      <div className="identity-input">
        <label htmlFor={meaning}>Meaning</label>
        <textarea id={meaning} name="meaning" rows={4} maxLength={noteLength} required />
      </div>
      {error && <p className="identity-error" role="alert">{error}</p>}
      <Button type="submit">Insert definition and link</Button>
    </form>
  </dialog>
}
