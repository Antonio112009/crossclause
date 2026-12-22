// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useId, useRef, useState, type FormEvent, type Ref } from "react"
import { useEditorState, type Editor } from "@tiptap/react"
import { closeHistory } from "@tiptap/pm/history"
import type { Node as ProseMirrorNode } from "@tiptap/pm/model"
import { Table2, X } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { clauseParagraphEnd } from "@/lib/contract"
import { contractTableColumns, contractTableRows, insertContractTable, newContractTable } from "@/lib/contract-tables"

type Anchor = { position: number; document: ProseMirrorNode }

export function TableInsert({ editor, triggerRef }: { editor: Editor; triggerRef?: Ref<HTMLButtonElement> }) {
  const t = useTranslations("editorTable")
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
      setMessage(t("reopen"))
      return
    }
    const form = new FormData(event.currentTarget)
    const rows = Number(form.get("rows"))
    const columns = Number(form.get("columns"))
    if (!Number.isInteger(rows) || rows < 1 || rows > contractTableRows ||
      !Number.isInteger(columns) || columns < 1 || columns > contractTableColumns) {
      setMessage(t("invalid"))
      return
    }
    if (!insertContractTable(editor, saved.position, newContractTable(rows, columns, form.has("header")))) {
      setMessage(t("failed"))
      return
    }
    dialog.current?.close()
    editor.view.focus()
  }

  return <>
    <Button ref={triggerRef} size="icon-sm" variant="ghost" type="button" aria-haspopup="dialog"
      aria-label={t("title")} title={t("title")} disabled={!available} onClick={show}><Table2 aria-hidden="true" /></Button>
    <dialog aria-labelledby={id + "-title"} className="snapshot-dialog contract-share-dialog" ref={dialog}
      onClose={() => { anchor.current = null }}
      onKeyDown={event => { if (event.key === "Escape") event.stopPropagation() }}>
      <header className="snapshot-header">
        <h2 id={id + "-title"}>{t("title")}</h2>
        <Button size="icon-sm" variant="ghost" type="button" aria-label={t("close")}
          onClick={() => dialog.current?.close()}><X aria-hidden="true" /></Button>
      </header>
      <form className="contract-share-body clause-link-form" onSubmit={insert}>
        <div className="identity-input">
          <label htmlFor={id + "-rows"}>{t("rows")}</label>
          <input id={id + "-rows"} name="rows" type="number" min={1} max={contractTableRows} step={1} defaultValue={3} required autoFocus />
        </div>
        <div className="identity-input">
          <label htmlFor={id + "-columns"}>{t("columns")}</label>
          <input id={id + "-columns"} name="columns" type="number" min={1} max={contractTableColumns} step={1} defaultValue={3} required />
        </div>
        <label className="clause-link-wording"><input name="header" type="checkbox" defaultChecked /> {t("header")}</label>
        <Button type="submit">{t("insert")}</Button>
        {message && <p className="identity-error" role="alert">{message}</p>}
      </form>
    </dialog>
  </>
}

const tableActions = ["addRowAfter", "addColumnAfter", "deleteRow", "deleteColumn", "deleteTable"] as const

export function TableOptions({ editor }: { editor: Editor }) {
  const t = useTranslations("editorTable")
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

  function apply(command: typeof tableActions[number]) {
    if (!editor.isEditable || !allowed[command]) return
    if (list.current) list.current.open = false
    const action = editor.chain().focus().command(({ tr }) => { closeHistory(tr); return true })
    if (action[command]().run()) editor.view.dispatch(closeHistory(editor.state.tr))
  }

  return <details className="table-options" ref={list}>
    <summary>{t("options")}</summary>
    <div role="group" aria-label={t("commands")}>
      {tableActions.map(action => <Button key={action} type="button" variant="ghost" size="sm"
        disabled={!allowed[action]} onClick={() => apply(action)}>{t(action)}</Button>)}
    </div>
  </details>
}
