// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useId, useRef, useState, type FormEvent, type Ref } from "react"
import { useEditorState, type Editor } from "@tiptap/react"
import { Scissors, X } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { clauseSplitPoint, clauseTitleLimit, reviewClauseSplit, splitClauseInEditor } from "@/lib/contract"

export function SplitClauseDialog({ editor, trigger }: { editor: Editor; trigger: Ref<HTMLButtonElement> }) {
  const t = useTranslations("splitClause")
  const dialog = useRef<HTMLDialogElement>(null)
  const heading = useId()
  const name = useId()
  const [review, setReview] = useState<ReturnType<typeof reviewClauseSplit>>()
  const [error, setError] = useState<string>()
  const available = useEditorState({ editor, selector: ({ editor }) => Boolean(clauseSplitPoint(editor)) })

  function open() {
    const next = reviewClauseSplit(editor)
    if (!next) return
    setReview(next)
    setError(undefined)
    dialog.current?.showModal()
  }

  function split(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!review) return
    const form = new FormData(event.currentTarget)
    const title = String(form.get("title") ?? "").trim()
    if (!title) {
      setError(t("missingTitle"))
      return
    }
    const redirected = form.getAll("redirect").map(Number)
    if (!splitClauseInEditor(editor, review, `clause-${crypto.randomUUID()}`, title, redirected)) {
      setError(t("stale"))
      return
    }
    dialog.current?.close()
    editor.view.focus()
  }

  return <>
    <Button ref={trigger} size="icon-sm" variant="ghost" type="button" aria-label={t("title")} title={t("trigger")}
      disabled={!available} aria-haspopup="dialog" onClick={open}><Scissors /></Button>
    <dialog ref={dialog} className="snapshot-dialog contract-commands" aria-labelledby={heading}
      onClose={() => setReview(undefined)}
      onKeyDown={event => { if (event.key === "Escape") event.stopPropagation() }}>
      <header className="snapshot-header">
        <h2 id={heading}>{t("title")}</h2>
        <Button size="icon-sm" variant="ghost" aria-label={t("close")} onClick={() => dialog.current?.close()}><X /></Button>
      </header>
      {review && <form className="snapshot-body identity-form space-y-4" onSubmit={split}>
        <p>{t("describe", { title: review.point.original.attrs.title })}</p>
        <div className="identity-input">
          <label htmlFor={name}>{t("newTitle")}</label>
          <input id={name} name="title" autoFocus autoComplete="off" maxLength={clauseTitleLimit} required />
        </div>
        {review.links.length > 0 && <fieldset>
          <legend className="font-semibold">{t("references")}</legend>
          <p>{t("selectLinks")}</p>
          {review.links.map(link => <label key={link.position} className="flex items-start gap-3 text-sm">
            <input className="mt-1 shrink-0" type="checkbox" name="redirect" value={link.position} />
            <span className="min-w-0 wrap-anywhere">
              <strong className="block">{t("source", { number: link.sourceNumber, title: link.sourceTitle, occurrence: link.occurrence })}</strong>
              {link.before}<b>{link.wording}</b>{link.after}
            </span>
          </label>)}
        </fieldset>}
        {review.dependentWording > 0 && <p>{t("dependentWording", { count: review.dependentWording })}</p>}
        {review.definedTerms > 0 && <p>{t("definedTerms")}</p>}
        {error && <p className="identity-error" role="alert">{error}</p>}
        <Button type="submit">{t("submit")}</Button>
      </form>}
    </dialog>
  </>
}
