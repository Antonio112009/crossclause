// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent, type RefObject } from "react"
import type { Editor } from "@tiptap/react"
import type { Node as ProseMirrorNode } from "@tiptap/pm/model"
import { Braces, FileSymlink, Plus, Slash, Superscript, Table2, X } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { ContractReferenceDialog } from "@/components/contract-reference-dialog"
import { EditorMenu } from "@/components/editor-menu"
import { FootnoteDialog } from "@/components/footnote-dialog"
import { TextVariableDialog } from "@/components/text-variable-dialog"
import type { TextVariableSources } from "@/lib/text-variables"
import { DefinitionDialog, type DefinitionLocation } from "@/components/definition-dialog"
import { TableInsert, TableOptions } from "@/components/table-controls"
import { insertContractTable, newContractTable } from "@/lib/contract-tables"
import { clauseAt, clauseParagraphEnd, insertContractPageBreak, pageBreakInsertionPoint } from "@/lib/contract"

const commands = ["reference", "clause", "heading", "definition", "footnote", "variable", "table", "page-break", "signature", "contract-reference"] as const
type InsertCommand = typeof commands[number]
const topLevelCommands = new Set<InsertCommand>(["clause", "definition", "table", "signature"])

type Anchor = { doc: ProseMirrorNode; position: number; typed: boolean }

export function InsertCommands({ editor, clauseLink, openClauseForm, variableSources, contractReferences }: {
  editor: Editor
  clauseLink: RefObject<HTMLButtonElement | null>
  openClauseForm: (position: number, kind: "add" | "rename") => void
  variableSources?: TextVariableSources
  contractReferences?: { href: string; onLinked: () => void }
}) {
  const t = useTranslations("insertion")
  const panel = useRef<HTMLDialogElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const contractReference = useRef<HTMLButtonElement>(null)
  const footnote = useRef<HTMLButtonElement>(null)
  const variable = useRef<HTMLButtonElement>(null)
  const table = useRef<HTMLButtonElement>(null)
  const anchor = useRef<Anchor | null>(null)
  const positionFrame = useRef<number | null>(null)
  const [usable, setUsable] = useState({ caret: false, table: false })
  const [query, setQuery] = useState("")
  const [definition, setDefinition] = useState<DefinitionLocation>()
  const heading = useId()
  const { selection } = editor.state
  const paragraphEnd = clauseParagraphEnd(selection)
  const activeClause = clauseAt(selection.$from)
  const term = query.trim().toLowerCase()
  const alias = term.replace(/^\//, "")
  const matches = commands.filter(command =>
    (!topLevelCommands.has(command) || paragraphEnd !== undefined) &&
      (command !== "contract-reference" || contractReferences !== undefined) &&
      (command !== "heading" || activeClause !== undefined) &&
      (command !== "page-break" || pageBreakInsertionPoint(selection) !== undefined) &&
      `/${command} ${t(command).toLowerCase()}`.includes(term))
    .sort((left, right) => Number(right === alias) - Number(left === alias))

  const placeAtCaret = useCallback(() => {
    const origin = anchor.current
    const dialog = panel.current
    if (!origin || !dialog || editor.isDestroyed || !editor.state.doc.eq(origin.doc)) return
    const caret = editor.view.coordsAtPos(origin.position)
    const above = window.innerHeight - caret.bottom < 185 && caret.top > window.innerHeight / 2
    dialog.dataset.above = String(above)
    dialog.style.setProperty("--insert-x", `${caret.left}px`)
    dialog.style.setProperty("--insert-y", `${above ? window.innerHeight - caret.top + 6 : caret.bottom + 6}px`)
  }, [editor])

  const followCaret = useCallback(() => {
    if (!panel.current?.open || positionFrame.current !== null) return
    positionFrame.current = requestAnimationFrame(() => {
      positionFrame.current = null
      if (panel.current?.open) placeAtCaret()
    })
  }, [placeAtCaret])

  const open = useCallback((typed: boolean) => {
    const dialog = panel.current
    if (!dialog || dialog.open || !editor.isEditable) return false
    const { doc, selection } = editor.state
    const { $from, empty, from } = selection
    if (!empty || !$from.parent.inlineContent) return false
    if (typed && $from.parentOffset > 0) {
      const prefix = $from.parent.textBetween($from.parentOffset - 1, $from.parentOffset, undefined, "\uFFFC")
      if (!/\s$/.test(prefix)) return false
    }
    anchor.current = { doc, position: from, typed }
    placeAtCaret()
    setQuery("")
    dialog.showModal()
    search.current?.focus({ preventScroll: true })
    followCaret()
    return true
  }, [editor, followCaret, placeAtCaret])

  useEffect(() => {
    const target = editor.view.dom
    function onSlash(event: globalThis.KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing || event.repeat || event.key !== "/" ||
        event.altKey || event.ctrlKey || event.metaKey || event.target !== target) return
      if (open(true)) {
        event.preventDefault()
        event.stopPropagation()
      }
    }
    target.addEventListener("keydown", onSlash, true)
    window.addEventListener("scroll", followCaret, { capture: true, passive: true })
    window.addEventListener("resize", followCaret)
    return () => {
      target.removeEventListener("keydown", onSlash, true)
      window.removeEventListener("scroll", followCaret, true)
      window.removeEventListener("resize", followCaret)
      if (positionFrame.current !== null) cancelAnimationFrame(positionFrame.current)
      positionFrame.current = null
    }
  }, [editor, followCaret, open])

  function finish(action?: (position: number) => void) {
    const origin = anchor.current
    anchor.current = null
    panel.current?.close()
    if (!origin || !editor.isEditable) return
    editor.view.focus()
    if (!editor.state.doc.eq(origin.doc)) return
    const { selection } = editor.state
    if (!selection.empty || selection.from !== origin.position) editor.commands.setTextSelection(origin.position)
    action?.(origin.position)
  }

  function literal(value: string) {
    const typed = anchor.current?.typed
    finish(typed ? position => {
      editor.commands.insertContentAt(position, { type: "text", text: `/${value}` })
    } : undefined)
  }

  function select(id: InsertCommand) {
    if (id === "page-break") finish(() => { insertContractPageBreak(editor) })
    else if (id === "signature") finish(() => {
      const position = clauseParagraphEnd(editor.state.selection)
      if (position === undefined) return
      const fields = [["For and on behalf of"], ["Name"], ["Signature"], ["Date"]]
      if (insertContractTable(editor, position, newContractTable(fields.length, 2, false, fields))) {
        editor.commands.goToNextCell()
      }
    })
    else if (id === "clause" || id === "heading") finish(position => openClauseForm(position, id === "clause" ? "add" : "rename"))
    else if (id === "definition") finish(position => setDefinition({ position, document: editor.state.doc }))
    else finish(() => ({ reference: clauseLink, footnote, variable, table, "contract-reference": contractReference })[id].current?.click())
  }

  function navigate(event: KeyboardEvent<HTMLDialogElement>) {
    if (event.nativeEvent.isComposing) return
    if (event.key === "Escape") {
      event.preventDefault()
      event.stopPropagation()
      literal(query)
      return
    }
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const inSearch = event.target === search.current
    if (inSearch && event.key === "Backspace" && !query) {
      event.preventDefault()
      finish()
    } else if (inSearch && event.key === "Enter" && matches[0]) {
      event.preventDefault()
      select(matches[0])
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const buttons = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>("[data-command-result]"))
      const current = buttons.findIndex(button => button === event.target)
      if (!inSearch && current < 0) return
      const next = event.key === "ArrowUp" ? (inSearch ? buttons.at(-1) : buttons[current - 1]) : buttons[current + 1]
      event.preventDefault()
      const destination = next ?? search.current
      destination?.focus()
    }
  }

  return <>
    {definition && <DefinitionDialog editor={editor} location={definition} onClose={() => setDefinition(undefined)} />}
    <EditorMenu className="insert-menu" label={t("menu.label")} icon={Plus}
      onOpen={() => {
        const { selection } = editor.state
        setUsable({ caret: selection.empty && selection.$from.parent.inlineContent, table: clauseParagraphEnd(selection) !== undefined })
      }}
      items={[
        ...contractReferences ? [{ id: "contract-reference", label: t("menu.contract"), icon: FileSymlink, run: () => contractReference.current?.click() }] : [],
        { id: "footnote", label: t("menu.footnote"), icon: Superscript, run: () => footnote.current?.click() },
        { id: "variable", label: t("menu.variable"), icon: Braces, run: () => variable.current?.click() },
        { id: "table", label: t("menu.table"), icon: Table2, disabled: !usable.table, run: () => table.current?.click() },
        { id: "all", label: t("menu.all"), icon: Slash, disabled: !usable.caret, separated: true, run: () => { open(false) } },
      ]} />
    {contractReferences && <ContractReferenceDialog editor={editor} triggerRef={contractReference} {...contractReferences} />}
    <FootnoteDialog editor={editor} triggerRef={footnote} />
    <TextVariableDialog editor={editor} triggerRef={variable} variableSources={variableSources} />
    <TableInsert editor={editor} triggerRef={table} />
    <TableOptions editor={editor} />
    <dialog ref={panel} className="snapshot-dialog insert-commands" aria-labelledby={heading} onKeyDown={navigate}
      onCancel={event => { event.preventDefault(); finish() }}>
      <header className="snapshot-header">
        <h2 id={heading}>{t("title")}</h2>
        <Button size="icon-sm" variant="ghost" type="button" aria-label={t("close")} onClick={() => finish()}><X /></Button>
      </header>
      <label className="contract-command-search">
        <input ref={search} type="text" aria-label={t("search")} placeholder={t("search")}
          value={query} onChange={event => {
            const value = event.currentTarget.value
            if (anchor.current?.typed && /[0-9/.:]/.test(value)) literal(value)
            else setQuery(value)
          }} />
      </label>
      <div className="contract-command-results">
        {matches.map(command => <button key={command} data-command-result type="button" onClick={() => select(command)}>
          <span>/{command}</span>{t(command)}
        </button>)}
        {!matches.length && <p role="status">{t("empty")}</p>}
      </div>
    </dialog>
  </>
}
