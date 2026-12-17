// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useId, useRef, useState, type FormEvent, type Ref } from "react"
import { useEditorState, type Editor } from "@tiptap/react"
import { Combine, X } from "lucide-react"
import { Button } from "@/components/ui/button"
import { adjacentClauses, clauseMergeLinks, mergeClausesInEditor, targetTitle, type OrderedDraft } from "@/lib/contract"

type MergeSelection = {
  pair: NonNullable<ReturnType<typeof adjacentClauses>>
  links: ReturnType<typeof clauseMergeLinks>
}

export function MergeClauseDialog({ editor, draft, trigger }: { editor: Editor; draft: OrderedDraft; trigger: Ref<HTMLButtonElement> }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const [selection, setSelection] = useState<MergeSelection>()
  const [error, setError] = useState<string>()
  const available = useEditorState({ editor, selector: ({ editor }) => Boolean(adjacentClauses(editor)) })

  function open() {
    const pair = adjacentClauses(editor)
    if (!pair) return
    setSelection({ pair, links: clauseMergeLinks(editor.state.doc, pair.second.attrs.id) })
    setError(undefined)
    dialog.current?.showModal()
  }

  function merge(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selection) return
    const redirect = new FormData(event.currentTarget).get("links") === "redirect"
    if (!mergeClausesInEditor(editor, selection.pair, selection.links, redirect)) {
      setError("The clauses or their links changed. Close this dialogue and review the current wording.")
      return
    }
    dialog.current?.close()
    editor.view.focus()
  }

  return <>
    <Button ref={trigger} size="icon-sm" variant="ghost" type="button" aria-label="Merge with next clause" title="Merge with next clause"
      disabled={!available} aria-haspopup="dialog" onClick={open}><Combine /></Button>
    <dialog ref={dialog} className="snapshot-dialog contract-commands" aria-labelledby={heading}
      onClose={() => setSelection(undefined)} onKeyDown={event => { if (event.key === "Escape") event.stopPropagation() }}>
      <header className="snapshot-header">
        <h2 id={heading}>Merge with next clause</h2>
        <Button size="icon-sm" variant="ghost" aria-label="Close merge dialogue" onClick={() => dialog.current?.close()}><X /></Button>
      </header>
      {selection && <form className="snapshot-body identity-form" onSubmit={merge}>
        <p>Append the body of <strong>{targetTitle(selection.pair.second.attrs.id, draft.clauses)}</strong> to{" "}
          <strong>{targetTitle(selection.pair.first.attrs.id, draft.clauses)}</strong> and keep the first heading.</p>
        {selection.links.direct > 0 && <fieldset className="space-y-2">
          <legend>{selection.links.direct} {selection.links.direct === 1 ? "link points" : "links point"} to the second clause</legend>
          <label className="flex items-center gap-2"><input type="radio" name="links" value="unresolved" defaultChecked />
            Leave links unresolved for review</label>
          <label className="flex items-center gap-2"><input type="radio" name="links" value="redirect" />
            Redirect clause links to the combined clause</label>
        </fieldset>}
        {selection.links.definedTerms > 0 && <p>Defined-term links to the second clause need review after merging.</p>}
        {error && <p className="identity-error" role="alert">{error}</p>}
        <Button type="submit">Merge clauses</Button>
      </form>}
    </dialog>
  </>
}
