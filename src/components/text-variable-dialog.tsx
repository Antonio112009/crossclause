// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useId, useRef, useState, type FormEvent, type Ref } from "react"
import type { Editor } from "@tiptap/react"
import { closeHistory } from "@tiptap/pm/history"
import type { Node as ProseMirrorNode } from "@tiptap/pm/model"
import { Braces, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { readTextVariable, textVariables, variableNameLimit, variableValueLimit, type TextVariable } from "@/lib/text-variables"

type Cursor = { doc: ProseMirrorNode; position: number; variables: Map<string, TextVariable> }

export function TextVariableDialog({ editor, triggerRef }: { editor: Editor; triggerRef?: Ref<HTMLButtonElement> }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [cursor, setCursor] = useState<Cursor | null>(null)
  const [shown, setShown] = useState(false)
  const [existingId, setExistingId] = useState("")
  const [message, setMessage] = useState("")
  const id = useId()
  const existing = cursor?.variables.get(existingId)

  useEffect(() => {
    if (shown && dialog.current && !dialog.current.open) dialog.current.showModal()
  }, [shown])

  function show() {
    if (!editor.isEditable) return
    const { doc, selection } = editor.state
    const canInsert = selection.empty && selection.$from.parent.inlineContent
    setExistingId("")
    setCursor(canInsert ? { doc, position: selection.from, variables: textVariables(doc) } : null)
    setMessage(canInsert ? "" : "Place the cursor in a paragraph to insert a text variable.")
    setShown(true)
  }

  function insert(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editor.isEditable || !cursor || !cursor.doc.eq(editor.state.doc)) {
      setMessage("Reopen the variable form to use the current document.")
      return
    }
    const form = new FormData(event.currentTarget)
    const field = existing ?? readTextVariable({ id: crypto.randomUUID(), name: form.get("name"), value: form.get("value") })
    if (!field) {
      setMessage("Enter a name and a text value on one line.")
      return
    }
    if (!existing && [...cursor.variables.values()].some(variable =>
      variable.name.toLocaleLowerCase("en-GB") === field.name.toLocaleLowerCase("en-GB"))) {
      setMessage("A text variable already uses this name. Select it from the list.")
      return
    }

    editor.chain().command(({ tr }) => { closeHistory(tr); return true })
      .insertContentAt(cursor.position, { type: "textVariable", attrs: field }).run()
    if (editor.state.doc.eq(cursor.doc)) {
      setMessage("Could not insert a text variable at this selection.")
      return
    }
    editor.view.dispatch(closeHistory(editor.state.tr))
    dialog.current?.close()
    if (!editor.isDestroyed) editor.view.focus()
  }

  return <>
    <Button ref={triggerRef} size="icon-sm" variant="ghost" type="button" aria-label="Insert text variable"
      title="Insert text variable" aria-haspopup="dialog" onClick={show}><Braces aria-hidden="true" /></Button>
    <dialog aria-labelledby={id + "-title"} className="snapshot-dialog contract-share-dialog" ref={dialog}
      onClose={() => {
        setShown(false)
        setCursor(null)
      }} onKeyDown={event => { if (event.key === "Escape") event.stopPropagation() }}>
      <header className="snapshot-header">
        <h2 id={id + "-title"}>Insert text variable</h2>
        <Button size="icon-sm" variant="ghost" type="button" aria-label="Close variable form"
          onClick={() => dialog.current?.close()}><X aria-hidden="true" /></Button>
      </header>
      <form className="contract-share-body clause-link-form" onSubmit={insert}>
        {cursor && <>
          {cursor.variables.size > 0 && <div className="identity-input">
            <label htmlFor={id + "-existing"}>Variable</label>
            <select id={id + "-existing"} value={existingId} onChange={event => setExistingId(event.target.value)} autoFocus>
              <option value="">New text variable</option>
              {[...cursor.variables.values()].map(field => <option key={field.id} value={field.id}>{field.name}</option>)}
            </select>
          </div>}
          {existing ? <p>Current value · {existing.value}</p> : <>
            <div className="identity-input">
              <label htmlFor={id + "-name"}>Variable name</label>
              <input id={id + "-name"} name="name" maxLength={variableNameLimit} required autoFocus={!cursor.variables.size} />
            </div>
            <div className="identity-input">
              <label htmlFor={id + "-value"}>Text value</label>
              <input id={id + "-value"} name="value" maxLength={variableValueLimit} required />
            </div>
          </>}
          <Button type="submit">Insert variable</Button>
        </>}
        {message && <p className="identity-error" role="alert">{message}</p>}
      </form>
    </dialog>
  </>
}
