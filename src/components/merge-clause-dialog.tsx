// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useId, useRef, useState, type FormEvent, type Ref } from "react"
import { useEditorState, type Editor } from "@tiptap/react"
import { Combine, X } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { adjacentClauses, clauseMergeLinks, mergeClausesInEditor, targetTitle, type OrderedDraft } from "@/lib/contract"

type MergeSelection = {
  pair: NonNullable<ReturnType<typeof adjacentClauses>>
  links: ReturnType<typeof clauseMergeLinks>
}

export function MergeClauseDialog({ editor, draft, trigger }: { editor: Editor; draft: OrderedDraft; trigger: Ref<HTMLButtonElement> }) {
  const t = useTranslations("mergeClause")
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const [selection, setSelection] = useState<MergeSelection>()
  const [error, setError] = useState<string>()
  const available = useEditorState({ editor, selector: ({ editor }) => Boolean(adjacentClauses(editor)) })

  function open() {
    const pair = adjacentClauses(editor)
    if (!pair) return
    setSelection({ pair, links: clauseMergeLinks(editor.state.doc, pair.second.attrs.id, pair.first.attrs.id) })
    setError(undefined)
    dialog.current?.showModal()
  }

  function merge(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selection) return
    const redirect = new FormData(event.currentTarget).get("links") === "redirect"
    if (!mergeClausesInEditor(editor, selection.pair, selection.links, redirect)) {
      setError(t("stale"))
      return
    }
    dialog.current?.close()
    editor.view.focus()
  }

  return <>
    <Button ref={trigger} size="icon-sm" variant="ghost" type="button" aria-label={t("title")} title={t("title")}
      disabled={!available} aria-haspopup="dialog" onClick={open}><Combine /></Button>
    <dialog ref={dialog} className="snapshot-dialog contract-commands" aria-labelledby={heading}
      onClose={() => setSelection(undefined)} onKeyDown={event => { if (event.key === "Escape") event.stopPropagation() }}>
      <header className="snapshot-header">
        <h2 id={heading}>{t("title")}</h2>
        <Button size="icon-sm" variant="ghost" aria-label={t("close")} onClick={() => dialog.current?.close()}><X /></Button>
      </header>
      {selection && <form className="snapshot-body identity-form" onSubmit={merge}>
        <p>{t.rich("description", {
          second: targetTitle(selection.pair.second.attrs.id, draft.clauses),
          first: targetTitle(selection.pair.first.attrs.id, draft.clauses),
          strong: text => <strong>{text}</strong>,
        })}</p>
        {selection.links.direct > 0 && <fieldset className="space-y-2">
          <legend>{t("links", { count: selection.links.direct })}</legend>
          <label className="flex items-center gap-2"><input type="radio" name="links" value="unresolved" defaultChecked />
            {t("unresolved")}</label>
          <label className="flex items-center gap-2"><input type="radio" name="links" value="redirect" />
            {t("redirect")}</label>
        </fieldset>}
        {selection.links.definedTerms > 0 && <p>{t("definedTerms")}</p>}
        {error && <p className="identity-error" role="alert">{error}</p>}
        <Button type="submit">{t("submit")}</Button>
      </form>}
    </dialog>
  </>
}
