// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { clauseOutline } from "@/lib/clause-hierarchy"
import { useEffect, useId, useRef, useState, type FormEvent, type Ref } from "react"
import type { JSONContent } from "@tiptap/core"
import type { Editor } from "@tiptap/react"
import { closeHistory } from "@tiptap/pm/history"
import type { Node as ProseMirrorNode } from "@tiptap/pm/model"
import { Link2, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { isClauseId, isTarget, referenceRelationship, referenceRelationshipLabels, referenceWording, referenceWordingLimit,
  targetClause, targetTitle, type OrderedDraft, type Target } from "@/lib/contract"

type LinkSelection = {
  doc: ProseMirrorNode; from: number; to: number; wording?: string; target?: Target
  relationship?: ReturnType<typeof referenceRelationship>; marks?: JSONContent["marks"]
}

export function ClauseLinkDialog({ editor, draft, triggerRef, editing }: {
  editor: Editor
  draft: OrderedDraft
  triggerRef?: Ref<HTMLButtonElement>
  editing?: { source: HTMLButtonElement; onChange: () => void }
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [selection, setSelection] = useState<LinkSelection | null>(null)
  const [shown, setShown] = useState(false)
  const [message, setMessage] = useState("")
  const id = useId()

  useEffect(() => {
    if (shown && dialog.current && !dialog.current.open) dialog.current.showModal()
  }, [shown])

  function show() {
    if (!editor.isEditable) return
    const { doc, selection: selected } = editor.state
    const { from, to, $from, $to } = selected
    setMessage("")
    if (editing) {
      const { source } = editing
      const position = editor.view.dom.contains(source) ? editor.view.posAtDOM(source, 0, -1) : null
      const reference = position === null ? null : doc.nodeAt(position)
      const target = reference?.attrs.target
      if (position === null || reference?.type.name !== "reference" || !isTarget(target) || source.dataset.reference !== target) {
        setSelection(null)
        setMessage("Open this reference again to edit its current source.")
      } else {
        setSelection({ doc, from: position, to: position + reference.nodeSize, target,
          wording: referenceWording(reference.attrs.wording), relationship: referenceRelationship(reference.attrs.relationship),
          marks: reference.marks.map(mark => mark.toJSON()) })
      }
    } else if (!$from.sameParent($to) || !$from.parent.inlineContent) {
      setSelection(null)
      setMessage("Place the cursor or select words within one paragraph.")
    } else {
      let containsInlineNode = false
      doc.nodesBetween(from, to, node => { if (node.isInline && !node.isText) containsInlineNode = true })
      const wording = containsInlineNode ? undefined : referenceWording(doc.textBetween(from, to))
      setSelection({ doc, from, to, wording })
    }
    setShown(true)
  }

  function apply(content: JSONContent | null) {
    const chosen = selection
    if (!editor.isEditable || !chosen || !editor.state.doc.eq(chosen.doc)) {
      setMessage("Reopen the link picker to use the current document.")
      return
    }
    const range = { from: chosen.from, to: chosen.to }
    const transaction = editor.chain().command(({ tr }) => { closeHistory(tr); return true })
    const changed = content ? transaction.insertContentAt(range, content).run() : transaction.deleteRange(range).run()
    if (!changed || editor.state.doc.eq(chosen.doc)) {
      setMessage(editing ? "The reference has no changes to save." : "Could not insert a link at this selection.")
      return
    }
    editor.view.dispatch(closeHistory(editor.state.tr))
    dialog.current?.close()
    editing?.onChange()
    if (!editor.isDestroyed) editor.view.focus()
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const destination = form.get("target")
    if (!isClauseId(destination) || !draft.order.includes(destination)) {
      setMessage("Choose a destination clause.")
      return
    }

    const previous = selection?.target
    const target = previous && targetClause(previous) === destination ? previous : destination
    const inputWording = form.get("wording")
    const wording = editing ? referenceWording(inputWording) : form.get("keepWording") === "on" ? selection?.wording : undefined
    if (editing && typeof inputWording === "string" && inputWording.trim() && !wording) {
      setMessage("Enter link wording on a single line.")
      return
    }
    apply({ type: "reference", attrs: { target, relationship: referenceRelationship(form.get("relationship")), wording },
      marks: selection?.marks })
  }

  const wording = selection?.wording
  const label = editing ? "Edit this reference" : "Insert clause reference"
  const destination = selection?.target ? targetClause(selection.target) : null
  const destinations = selection ? [...clauseOutline(draft).values()].map(({ id: clause, number }) => ({ clause, number, title: targetTitle(clause, draft.clauses) })) : []
  const repeatedHeading = new Set(destinations.map(({ title }) => title.toLocaleLowerCase("en-GB"))).size < destinations.length
  return <>
    {editing ? <Button type="button" size="sm" variant="outline" aria-haspopup="dialog" onClick={show}>{label}</Button>
      : <Button ref={triggerRef} size="icon-sm" variant="ghost" type="button" aria-label={label} title={label} onClick={show}>
        <Link2 aria-hidden="true" />
      </Button>}
    <dialog aria-labelledby={`${id}-title`} className="snapshot-dialog contract-share-dialog" ref={dialog}
      onClose={() => {
        setShown(false)
        setSelection(null)
      }}
      onKeyDown={event => { if (event.key === "Escape") event.stopPropagation() }}>
      <header className="snapshot-header">
        <h2 id={`${id}-title`}>{label}</h2>
        <Button size="icon-sm" variant="ghost" type="button" aria-label="Close clause reference" onClick={() => dialog.current?.close()}><X /></Button>
      </header>
      <form className="contract-share-body clause-link-form" onSubmit={save}>
        {selection && <>
          <div className="identity-input">
            <label htmlFor={`${id}-target`}>Destination clause</label>
            <select id={`${id}-target`} name="target" defaultValue={destination && draft.order.includes(destination) ? destination : ""}
              aria-describedby={repeatedHeading ? `${id}-duplicate` : undefined} required autoFocus>
              <option value="" disabled>Choose a clause</option>
              {destinations.map(({ clause, number, title }) => <option key={clause} value={clause}>{number}. {title}</option>)}
            </select>
            {repeatedHeading && <p id={`${id}-duplicate`}>Use clause numbers to distinguish clauses with the same heading.</p>}
          </div>
          <div className="identity-input">
            <label htmlFor={`${id}-relationship`}>Link type</label>
            <select id={`${id}-relationship`} name="relationship" defaultValue={selection.relationship ?? "cross-reference"}>
              {Object.entries(referenceRelationshipLabels).map(([relation, label]) =>
                <option key={relation} value={relation}>{label}</option>)}
            </select>
          </div>
          {editing ? <div className="identity-input">
            <label htmlFor={`${id}-wording`}>Link wording</label>
            <input id={`${id}-wording`} name="wording" defaultValue={wording} maxLength={referenceWordingLimit} />
          </div> : wording && <label className="clause-link-wording">
            <input type="checkbox" name="keepWording" defaultChecked /> Keep “{wording}” as the link text
          </label>}
          <Button type="submit">{editing ? "Save reference" : "Insert reference"}</Button>
          {editing && <Button type="button" variant="outline" onClick={() =>
            apply(wording ? { type: "text", text: wording, marks: selection.marks } : null)}>Remove link</Button>}
        </>}
        {message && <p role="alert" className="identity-error">{message}</p>}
      </form>
    </dialog>
  </>
}
