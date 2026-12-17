// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useId, useRef, useState, type FormEvent } from "react"
import type { Editor } from "@tiptap/react"
import type { Node as ProseMirrorNode } from "@tiptap/pm/model"
import { Link2, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { isClauseId, referenceWording, targetTitle, type OrderedDraft } from "@/lib/contract"

type LinkSelection = { doc: ProseMirrorNode; from: number; to: number; wording?: string }

export function ClauseLinkDialog({ editor, draft }: { editor: Editor; draft: OrderedDraft }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [selection, setSelection] = useState<LinkSelection | null>(null)
  const [shown, setShown] = useState(false)
  const [message, setMessage] = useState("")
  const id = useId()

  useEffect(() => {
    if (shown && dialog.current && !dialog.current.open) dialog.current.showModal()
  }, [shown])

  function show() {
    const { doc, selection: selected } = editor.state
    const { from, to, $from, $to } = selected
    setMessage("")
    if (!$from.sameParent($to) || !$from.parent.inlineContent) {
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

  function insert(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const chosen = selection
    if (!chosen || !editor.state.doc.eq(chosen.doc)) {
      setMessage("Reopen the link picker to use the current selection.")
      return
    }
    const form = new FormData(event.currentTarget)
    const target = form.get("target")
    if (!isClauseId(target) || !draft.order.includes(target)) {
      setMessage("Choose a destination clause.")
      return
    }

    const attrs = { target, wording: form.get("keepWording") === "on" ? chosen.wording : undefined }
    editor.commands.insertContentAt({ from: chosen.from, to: chosen.to }, { type: "reference", attrs })
    if (editor.state.doc.eq(chosen.doc)) {
      setMessage("Could not insert a link at this selection.")
      return
    }
    dialog.current?.close()
    window.requestAnimationFrame(() => { if (!editor.isDestroyed) editor.view.focus() })
  }

  const wording = selection?.wording
  return <>
    <Button size="icon-sm" variant="ghost" type="button" aria-label="Insert clause reference" title="Insert clause reference" onClick={show}>
      <Link2 aria-hidden="true" />
    </Button>
    <dialog aria-labelledby={`${id}-title`} className="snapshot-dialog contract-share-dialog" ref={dialog}
      onClose={() => {
        setShown(false)
        setSelection(null)
      }}
      onKeyDown={event => { if (event.key === "Escape") event.stopPropagation() }}>
      <header className="snapshot-header">
        <h2 id={`${id}-title`}>Insert clause reference</h2>
        <Button size="icon-sm" variant="ghost" type="button" aria-label="Close clause reference" onClick={() => dialog.current?.close()}><X /></Button>
      </header>
      <form className="contract-share-body clause-link-form" onSubmit={insert}>
        {selection && <>
          <div className="identity-input">
            <label htmlFor={`${id}-target`}>Destination clause</label>
            <select id={`${id}-target`} name="target" defaultValue="" required autoFocus>
              <option value="" disabled>Choose a clause</option>
              {draft.order.map((clause, index) => <option key={clause} value={clause}>{index + 1}. {targetTitle(clause, draft.clauses)}</option>)}
            </select>
          </div>
          {wording && <label className="clause-link-wording">
            <input type="checkbox" name="keepWording" defaultChecked /> Keep “{wording}” as the link text
          </label>}
          <Button type="submit">Insert reference</Button>
        </>}
        {message && <p role="alert" className="identity-error">{message}</p>}
      </form>
    </dialog>
  </>
}
