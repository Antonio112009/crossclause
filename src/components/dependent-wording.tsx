// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useId, useRef, useState, type FormEvent, type Ref } from "react"
import type { Node as ProseMirrorNode } from "@tiptap/pm/model"
import { useEditorState, type Editor } from "@tiptap/react"
import { ArrowRight, TextQuote, X } from "lucide-react"
import { useTranslations } from "next-intl"
import type { PassageMark } from "@/components/contract-reference-lists"
import { Button } from "@/components/ui/button"
import { useTargetLabel } from "@/components/use-target-label"
import { clauseOutline } from "@/lib/clause-hierarchy"
import { isClauseId, referenceRelationship, referenceRelationshipLabels, targetTitle,
  type ClauseId, type OrderedDraft, type ReferenceRelationship } from "@/lib/contract"
import { changeDependency, dependencyRanges, dependencySelection, type Dependency, type DependencyRange } from "@/lib/dependent-wording"

type Marked = Dependency & DependencyRange
type Failure = "cursor" | "stale" | "unchanged" | "unavailable" | "incomplete"

function wording(doc: ProseMirrorNode, { from, to }: DependencyRange) {
  return doc.textBetween(from, to, " ", node => node.attrs.label ?? node.attrs.value ?? " ")
}

/** Marks the selected words, or changes what an already marked passage depends on. */
export function DependencyDialog({ editor, draft, editing, triggerRef }: {
  editor: Editor
  draft: OrderedDraft
  editing?: Marked
  triggerRef?: Ref<HTMLButtonElement>
}) {
  const t = useTranslations("clauseLink")
  const dialog = useRef<HTMLDialogElement>(null)
  const [chosen, setChosen] = useState<{ doc: ProseMirrorNode; range: DependencyRange }>()
  const [failure, setFailure] = useState<Failure>()
  const id = useId()
  const label = t(editing ? "dependency.edit" : "dependency.mark")

  function open() {
    const { doc, selection } = editor.state
    const range = editing ?? dependencySelection(selection)
    setChosen(range ? { doc, range } : undefined)
    setFailure(range ? undefined : "cursor")
    dialog.current?.showModal()
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const target = form.get("target")
    const type = form.get("relationship")
    if (!chosen || !isClauseId(target) || !draft.order.includes(target) || !type) {
      setFailure("incomplete")
      return
    }
    const { clause, from, to } = chosen.range
    const result = changeDependency(editor, chosen.doc, editing ?? null,
      { clause, from, to, target, relationship: referenceRelationship(type) })
    if (result !== "saved") {
      setFailure(result)
      return
    }
    dialog.current?.close()
    editor.view.focus()
  }

  const destinations = chosen ? [...clauseOutline(draft).values()].filter(entry => entry.id !== chosen.range.clause) : []
  return <>
    {editing ? <Button type="button" size="sm" variant="outline" aria-haspopup="dialog" onClick={open}>{t("dependency.change")}</Button>
      : <Button ref={triggerRef} size="icon-sm" variant="ghost" type="button" aria-label={label} title={label} aria-haspopup="dialog"
        onClick={open}><TextQuote aria-hidden="true" /></Button>}
    <dialog ref={dialog} className="snapshot-dialog contract-share-dialog" aria-labelledby={`${id}-title`}
      onClose={() => setChosen(undefined)} onKeyDown={event => { if (event.key === "Escape") event.stopPropagation() }}>
      <header className="snapshot-header">
        <h2 id={`${id}-title`}>{label}</h2>
        <Button size="icon-sm" variant="ghost" type="button" aria-label={t("dependency.close")} onClick={() => dialog.current?.close()}><X /></Button>
      </header>
      <form className="contract-share-body clause-link-form" onSubmit={save}>
        {chosen && <>
          <blockquote className="dependency-quote">{wording(chosen.doc, chosen.range)}</blockquote>
          <div className="identity-input">
            <label htmlFor={`${id}-target`}>{t("dependency.target")}</label>
            <select id={`${id}-target`} name="target" required autoFocus
              defaultValue={editing && draft.order.includes(editing.target) ? editing.target : ""}>
              <option value="" disabled>{t("choose")}</option>
              {destinations.map(({ id: clause, number }) => <option key={clause} value={clause}>{number}. {targetTitle(clause, draft.clauses)}</option>)}
            </select>
          </div>
          <div className="identity-input">
            <label htmlFor={`${id}-relationship`}>{t("type")}</label>
            <select id={`${id}-relationship`} name="relationship" required defaultValue={editing?.relationship ?? ""}>
              <option value="" disabled>{t("dependency.chooseType")}</option>
              {(Object.keys(referenceRelationshipLabels) as ReferenceRelationship[]).map(relation =>
                <option key={relation} value={relation}>{t(`relationships.${relation}`)}</option>)}
            </select>
          </div>
          <Button type="submit">{t("dependency.save")}</Button>
        </>}
        {failure && <p role="alert" className="identity-error">{t(`dependency.${failure}`)}</p>}
      </form>
    </dialog>
  </>
}

/** Lists the marked passages of a clause in the inspector. */
export function DependentWordingList({ editor, clause, draft, editable, open, mark }: {
  editor: Editor
  clause: ClauseId
  draft: OrderedDraft
  editable: boolean
  open: (target: ClauseId, origin: HTMLButtonElement) => void
  mark: (clause: ClauseId) => PassageMark
}) {
  const t = useTranslations("clauseLink")
  const targetLabel = useTargetLabel()
  const heading = useId()
  const doc = useEditorState({ editor, selector: ({ editor }) => editor.state.doc, equalityFn: Object.is })
  const [failure, setFailure] = useState<{ doc: ProseMirrorNode; index: number; reason: Failure }>()
  const passages = dependencyRanges(doc, clause)
  if (!passages.length) return null

  function adjust(passage: Marked, index: number) {
    const selected = dependencySelection(editor.state.selection)
    const result = selected?.clause === clause ? changeDependency(editor, doc, passage, { ...passage, ...selected }) : "cursor"
    setFailure(result === "saved" ? undefined : { doc, index, reason: result })
  }

  function remove(passage: Marked) {
    if (changeDependency(editor, doc, passage, null) === "saved") editor.view.focus()
  }

  return <section className="linked dependent-passages" aria-labelledby={heading}>
    <h4 id={heading}>{t("dependency.title")}</h4>
    <ul>{passages.map((passage, index) => {
      const { target, relationship } = passage
      const label = `${targetLabel(target, clauseOutline(draft))} · ${t(`relationships.${relationship}`)}`
      return <li key={index} role="group" aria-label={label}>
        <button type="button" className="reference-card" data-target={target} data-unresolved={!draft.clauses[target] || undefined}
          {...mark(target)} onClick={event => open(target, event.currentTarget)}>
          <span className="reference-card-label">{label}</span>
          <span className="reference-card-title">{draft.clauses[target] ? targetTitle(target, draft.clauses) : t("dependency.removed")}
            <ArrowRight size={16} aria-hidden="true" /></span>
          <span className="dependency-quote">{wording(doc, passage)}</span>
        </button>
        {editable && <div className="dependency-actions">
          <DependencyDialog editor={editor} draft={draft} editing={passage} />
          <Button type="button" size="sm" variant="outline" onClick={() => adjust(passage, index)}>{t("dependency.useSelection")}</Button>
          <Button type="button" size="sm" variant="outline" onClick={() => remove(passage)}>{t("dependency.remove")}</Button>
        </div>}
        {failure?.index === index && failure.doc === doc && <p role="alert" className="identity-error">
          {t(failure.reason === "cursor" ? "dependency.sameClause" : `dependency.${failure.reason}`)}</p>}
      </li>
    })}</ul>
  </section>
}
