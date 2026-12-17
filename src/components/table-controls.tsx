// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useId, useRef, useState, type FormEvent, type Ref } from "react"
import { useEditorState, type Editor } from "@tiptap/react"
import { closeHistory } from "@tiptap/pm/history"
import type { Node as ProseMirrorNode } from "@tiptap/pm/model"
import { Selection } from "@tiptap/pm/state"
import { Table2, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { clauseParagraphEnd } from "@/lib/contract"
import { contractTableColumns, contractTableRows, newContractTable } from "@/lib/contract-tables"

type Anchor = { position: number; document: ProseMirrorNode }

export function TableInsert({ editor, triggerRef }: { editor: Editor; triggerRef?: Ref<HTMLButtonElement> }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const anchor = useRef<Anchor | null>(null)
  const [message, setMessage] = useState("")
  const id = useId()
  const available = useEditorState({ editor, selector: ({ editor }) => clauseParagraphEnd(editor.state.selection) !== undefined })

  function show() {
    const position = clauseParagraphEnd(editor.state.selection)
    if (!editor.isEditable || position === undefined) return
    anchor.current = { position, document: editor.state.doc }
    setMessage("")
    dialog.current?.showModal()
  }

  function insert(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const saved = anchor.current
    if (!saved || !editor.isEditable || !saved.document.eq(editor.state.doc)) {
      setMessage("Reopen the table form to use the current document.")
      return
    }
    const form = new FormData(event.currentTarget)
    const rows = Number(form.get("rows"))
    const columns = Number(form.get("columns"))
    if (!Number.isInteger(rows) || rows < 1 || rows > contractTableRows ||
      !Number.isInteger(columns) || columns < 1 || columns > contractTableColumns) {
      setMessage("Choose a valid number of rows and columns.")
      return
    }
    editor.chain().command(({ tr }) => { closeHistory(tr); return true })
      .insertContentAt(saved.position, newContractTable(rows, columns, form.has("header")), { updateSelection: false })
      .command(({ tr }) => {
        const caret = Selection.findFrom(tr.doc.resolve(saved.position), 1, true)
        if (caret) tr.setSelection(caret)
        return true
      }).run()
    if (editor.state.doc.eq(saved.document)) {
      setMessage("Could not insert a table here.")
      return
    }
    editor.view.dispatch(closeHistory(editor.state.tr))
    dialog.current?.close()
    editor.view.focus()
  }

  return <>
    <Button ref={triggerRef} size="icon-sm" variant="ghost" type="button" aria-haspopup="dialog"
      aria-label="Insert table" title="Insert table" disabled={!available} onClick={show}><Table2 aria-hidden="true" /></Button>
    <dialog aria-labelledby={id + "-title"} className="snapshot-dialog contract-share-dialog" ref={dialog}
      onClose={() => { anchor.current = null }}
      onKeyDown={event => { if (event.key === "Escape") event.stopPropagation() }}>
      <header className="snapshot-header">
        <h2 id={id + "-title"}>Insert table</h2>
        <Button size="icon-sm" variant="ghost" type="button" aria-label="Close table form"
          onClick={() => dialog.current?.close()}><X aria-hidden="true" /></Button>
      </header>
      <form className="contract-share-body clause-link-form" onSubmit={insert}>
        <div className="identity-input">
          <label htmlFor={id + "-rows"}>Rows</label>
          <input id={id + "-rows"} name="rows" type="number" min={1} max={contractTableRows} step={1} defaultValue={3} required autoFocus />
        </div>
        <div className="identity-input">
          <label htmlFor={id + "-columns"}>Columns</label>
          <input id={id + "-columns"} name="columns" type="number" min={1} max={contractTableColumns} step={1} defaultValue={3} required />
        </div>
        <label className="clause-link-wording"><input name="header" type="checkbox" defaultChecked /> First row contains headings</label>
        <Button type="submit">Insert</Button>
        {message && <p className="identity-error" role="alert">{message}</p>}
      </form>
    </dialog>
  </>
}

const tableActions = [
  { id: "addRowAfter", label: "Insert row below" },
  { id: "addColumnAfter", label: "Insert column to the right" },
  { id: "deleteRow", label: "Remove row" },
  { id: "deleteColumn", label: "Remove column" },
  { id: "deleteTable", label: "Remove table" },
] as const

export function TableOptions({ editor }: { editor: Editor }) {
  const list = useRef<HTMLDetailsElement>(null)
  const dimensions = useEditorState({ editor, selector: ({ editor }) => {
    const { $from } = editor.state.selection
    for (let depth = $from.depth; depth > 0; depth--) {
      const node = $from.node(depth)
      if (node.type.name === "table") return { rows: node.childCount, columns: node.firstChild?.childCount ?? 0 }
    }
    return null
  } })
  if (!dimensions) return null
  const allowed = {
    addRowAfter: dimensions.rows < contractTableRows,
    addColumnAfter: dimensions.columns < contractTableColumns,
    deleteRow: dimensions.rows > 1,
    deleteColumn: dimensions.columns > 1,
    deleteTable: true,
  }

  function apply(command: typeof tableActions[number]["id"]) {
    if (!editor.isEditable || !allowed[command]) return
    if (list.current) list.current.open = false
    const action = editor.chain().focus().command(({ tr }) => { closeHistory(tr); return true })
    if (action[command]().run()) editor.view.dispatch(closeHistory(editor.state.tr))
  }

  return <details className="table-options" ref={list}>
    <summary>Table options</summary>
    <div role="group" aria-label="Table commands">
      {tableActions.map(action => <Button key={action.id} type="button" variant="ghost" size="sm"
        disabled={!allowed[action.id]} onClick={() => apply(action.id)}>{action.label}</Button>)}
    </div>
  </details>
}
