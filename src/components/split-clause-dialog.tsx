// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useId, useRef, useState, type FormEvent, type Ref } from "react"
import { useEditorState, type Editor } from "@tiptap/react"
import { Scissors, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import {
  clauseSplitPoint, clauseTitleLimit, references, splitClauseInEditor, targetClause, targetTitle,
  type ClauseSplitPoint, type OrderedDraft,
} from "@/lib/contract"

export function SplitClauseDialog({ editor, draft, trigger }: { editor: Editor; draft: OrderedDraft; trigger: Ref<HTMLButtonElement> }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const name = useId()
  const [point, setPoint] = useState<ClauseSplitPoint>()
  const [error, setError] = useState<string>()
  const available = useEditorState({ editor, selector: ({ editor }) => Boolean(clauseSplitPoint(editor)) })
  const inbound = point && draft.order.filter(id =>
    references(draft.clauses[id]).some(target => targetClause(target) === point.source),
  ).length

  function open() {
    const next = clauseSplitPoint(editor)
    if (!next) return
    setPoint(next)
    setError(undefined)
    dialog.current?.showModal()
  }

  function split(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!point) return
    const title = String(new FormData(event.currentTarget).get("title") ?? "").trim()
    if (!title) {
      setError("Enter a title for the new clause.")
      return
    }
    if (!splitClauseInEditor(editor, point, `clause-${crypto.randomUUID()}`, title)) {
      setError("The clause changed. Close this dialogue and choose the split point again.")
      return
    }
    dialog.current?.close()
    editor.view.focus()
  }

  return <>
    <Button ref={trigger} size="icon-sm" variant="ghost" type="button" aria-label="Split clause" title="Split clause at the caret"
      disabled={!available} aria-haspopup="dialog" onClick={open}><Scissors /></Button>
    <dialog ref={dialog} className="snapshot-dialog contract-commands" aria-labelledby={heading}
      onClose={() => setPoint(undefined)}
      onKeyDown={event => { if (event.key === "Escape") event.stopPropagation() }}>
      <header className="snapshot-header">
        <h2 id={heading}>Split clause</h2>
        <Button size="icon-sm" variant="ghost" aria-label="Close split dialogue" onClick={() => dialog.current?.close()}><X /></Button>
      </header>
      {point && <form className="snapshot-body identity-form" onSubmit={split}>
        <p>Move the text after the caret into a new clause after {targetTitle(point.source, draft.clauses)}.</p>
        {Boolean(inbound) && <p>Existing references still open the original clause. Review them after splitting.</p>}
        <div className="identity-input">
          <label htmlFor={name}>New clause title</label>
          <input id={name} name="title" autoFocus autoComplete="off" maxLength={clauseTitleLimit} required />
        </div>
        {error && <p className="identity-error" role="alert">{error}</p>}
        <Button type="submit">Split at caret</Button>
      </form>}
    </dialog>
  </>
}
