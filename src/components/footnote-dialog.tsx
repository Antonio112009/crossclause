// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useId, useRef, useState, type FormEvent } from "react"
import type { Editor } from "@tiptap/react"
import type { Node as ProseMirrorNode } from "@tiptap/pm/model"
import { Superscript, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { noteLength, noteText } from "@/lib/clause-notes"

export function FootnoteDialog({ editor }: { editor: Editor }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [selection, setSelection] = useState<{ doc: ProseMirrorNode; position: number } | null>(null)
  const [shown, setShown] = useState(false)
  const [message, setMessage] = useState("")
  const id = useId()

  useEffect(() => {
    if (shown && dialog.current && !dialog.current.open) dialog.current.showModal()
  }, [shown])

  function show() {
    const { doc, selection: selected } = editor.state
    setSelection(selected.$to.parent.inlineContent ? { doc, position: selected.to } : null)
    setMessage(selected.$to.parent.inlineContent ? "" : "Place the cursor in a paragraph to add a footnote.")
    setShown(true)
  }

  function insert(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selection || !editor.state.doc.eq(selection.doc)) {
      setMessage("Reopen the footnote form to use the current selection.")
      return
    }
    const text = noteText(new FormData(event.currentTarget).get("footnote"))
    if (!text) {
      setMessage("Enter the footnote text.")
      return
    }
    editor.commands.insertContentAt(selection.position, { type: "footnote", attrs: { text } })
    if (editor.state.doc.eq(selection.doc)) {
      setMessage("Could not insert a footnote at this selection.")
      return
    }
    dialog.current?.close()
    window.requestAnimationFrame(() => { if (!editor.isDestroyed) editor.view.focus() })
  }

  return <>
    <Button size="icon-sm" variant="ghost" type="button" aria-label="Add footnote" title="Add footnote" onClick={show}>
      <Superscript aria-hidden="true" />
    </Button>
    <dialog aria-labelledby={`${id}-title`} className="snapshot-dialog contract-share-dialog" ref={dialog}
      onClose={() => {
        setShown(false)
        setSelection(null)
      }}
      onKeyDown={event => { if (event.key === "Escape") event.stopPropagation() }}>
      <header className="snapshot-header">
        <h2 id={`${id}-title`}>Add footnote</h2>
        <Button size="icon-sm" variant="ghost" type="button" aria-label="Close footnote form" onClick={() => dialog.current?.close()}><X /></Button>
      </header>
      <form className="contract-share-body clause-link-form" onSubmit={insert}>
        {selection && <>
          <div className="identity-input">
            <label htmlFor={`${id}-text`}>Footnote text</label>
            <textarea id={`${id}-text`} name="footnote" maxLength={noteLength} rows={4} required autoFocus />
          </div>
          <Button type="submit">Insert footnote</Button>
        </>}
        {message && <p role="alert" className="identity-error">{message}</p>}
      </form>
    </dialog>
  </>
}
