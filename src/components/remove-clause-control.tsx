// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { clauseOutline } from "@/lib/clause-hierarchy"
import { useId, useRef, useState, type FormEvent } from "react"
import type { Node as ProseMirrorNode } from "@tiptap/pm/model"
import type { Editor } from "@tiptap/react"
import { Trash2, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { clauseImpact, type ClauseImpactPath } from "@/lib/clause-impact"
import { clauseAt, draftFromEditor, removeClauseInEditor, targetLabel, targetTitle, type ClauseId, type OrderedDraft } from "@/lib/contract"

type Removal = { clause: ClauseId; doc: ProseMirrorNode; draft: OrderedDraft; impact: ClauseImpactPath[] }

export function RemoveClauseControl({ clause, disabled, editor, selectClause }: {
  clause: ClauseId
  disabled: boolean
  editor: Editor | null
  selectClause: (clause: ClauseId) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const [removal, setRemoval] = useState<Removal>()
  const [error, setError] = useState(false)

  function remove(editor: Editor, id: ClauseId) {
    if (!removeClauseInEditor(editor, id)) return
    const next = clauseAt(editor.state.selection.$head)
    dialog.current?.close()
    if (next) selectClause(next)
  }

  function open() {
    if (!editor?.isEditable) return
    const { doc } = editor.state
    const draft = draftFromEditor(doc)
    const impact = clauseImpact(draft, clause)
    if (!impact.length) {
      remove(editor, clause)
      return
    }
    setRemoval({ clause, doc, draft, impact })
    setError(false)
    dialog.current?.showModal()
  }

  function confirm(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editor?.isEditable || !removal) return
    if (!editor.state.doc.eq(removal.doc)) {
      setError(true)
      return
    }
    remove(editor, removal.clause)
  }

  return <>
    <Button size="icon-sm" variant="ghost" type="button" disabled={disabled} aria-haspopup="dialog"
      aria-label="Remove selected clause" title="Remove selected clause" onClick={open}><Trash2 /></Button>
    <dialog ref={dialog} className="snapshot-dialog contract-commands" aria-labelledby={heading}
      onClose={() => setRemoval(undefined)} onKeyDown={event => { if (event.key === "Escape") event.stopPropagation() }}>
      <header className="snapshot-header">
        <h2 id={heading}>Review links before removing a clause</h2>
        <Button size="icon-sm" variant="ghost" aria-label="Close removal warning" onClick={() => dialog.current?.close()}><X /></Button>
      </header>
      {removal && <form className="snapshot-body identity-form" onSubmit={confirm}>
        <p>Removing <strong>{targetTitle(removal.clause, removal.draft.clauses)}</strong> affects these clauses.</p>
        <ul className="list-disc space-y-2 pl-5">
          {removal.impact.map(({ clause: id, via }) => <li key={id}>
            <strong>{targetLabel(id, clauseOutline(removal.draft))} · {targetTitle(id, removal.draft.clauses)}</strong>
            <p>{via.length ? `Via ${via.map(link => targetTitle(link, removal.draft.clauses)).join(" → ")}`
              : "Direct reference will remain unresolved"}</p>
          </li>)}
        </ul>
        {error && <p className="identity-error" role="alert">The draft changed. Close this dialogue and review the current links.</p>}
        <div className="flex gap-2">
          <Button type="button" variant="outline" autoFocus onClick={() => dialog.current?.close()}>Cancel</Button>
          <Button type="submit" variant="destructive" disabled={error}>Remove clause</Button>
        </div>
      </form>}
    </dialog>
  </>
}
