// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { DOMSerializer } from "@tiptap/pm/model"
import type { Editor } from "@tiptap/react"
import { useTranslations } from "next-intl"
import { useId, useLayoutEffect, useRef } from "react"
import { Button } from "@/components/ui/button"
import { IncomingContractReferences } from "@/components/contract-reference-lists"
import { clauseOutline } from "@/lib/clause-hierarchy"
import type { changedMoveReferences } from "@/lib/clause-move"
import type { IncomingReference } from "@/lib/contract-references"
import { editorDocument, isTarget, referenceText, targetTitle, type ClauseId, type OrderedDraft } from "@/lib/contract"

export type PendingMove = {
  source: Editor["state"]["doc"]
  original: OrderedDraft
  proposed: OrderedDraft
  id: ClauseId
  changes: ReturnType<typeof changedMoveReferences>
  incoming: readonly IncomingReference[]
  unchecked: boolean
}

export function ClauseMoveReview({ move, stale, apply, cancel }: {
  move: PendingMove; stale: boolean; apply: () => void; cancel: () => void
}) {
  const t = useTranslations("outlineClause")
  const contractText = useTranslations("contractReferences")
  const linkText = useTranslations("clauseLink")
  const dialog = useRef<HTMLDialogElement>(null)
  const sheet = useRef<HTMLDivElement>(null)
  const heading = useId()
  const outline = clauseOutline(move.proposed)

  // Render the proposed document separately so autosave, collaboration and undo only see confirmed moves.
  useLayoutEffect(() => {
    const modal = dialog.current!
    const paper = sheet.current!
    const schema = move.source.type.schema
    const proposed = schema.nodeFromJSON(editorDocument(move.proposed))
    const current = clauseOutline(move.original)
    paper.replaceChildren(DOMSerializer.fromSchema(schema).serializeFragment(proposed.content))
    for (const button of paper.querySelectorAll("button")) {
      button.disabled = true
      const { reference, referenceWording } = button.dataset
      if (isTarget(reference) && referenceText(reference, current, referenceWording) !== button.textContent) {
        button.dataset.pendingNumber = ""
      }
    }
    modal.showModal()
    const moved = paper.querySelector<HTMLElement>('[data-clause="' + move.id + '"]')
    if (moved) {
      moved.dataset.moving = ""
      moved.scrollIntoView({ block: "nearest" })
    }
    return () => modal.close()
  }, [move])

  return <dialog className="move-review" ref={dialog} aria-labelledby={heading}
    onCancel={event => { event.preventDefault(); cancel() }}
    onKeyDown={event => {
      event.stopPropagation()
      if (event.key === "Enter" && !event.repeat && !stale && !(event.target instanceof HTMLButtonElement)) {
        event.preventDefault()
        apply()
      }
    }}>
    <div className="move-sheet" tabIndex={0}><div className="paper" ref={sheet} /></div>
    <aside>
      <h2 id={heading}>{t("reviewMove")}</h2>
      <p>{outline.get(move.id)?.number}. {targetTitle(move.id, move.proposed.clauses)}</p>
      {stale && <p role="alert">{t("moveStale")}</p>}
      {move.unchecked && <p role="alert">{contractText("moveFailed")}</p>}
      {move.incoming.length > 0 && <div className="move-contracts" tabIndex={0}>
        <p>{contractText("moveIntro")}</p>
        <IncomingContractReferences references={move.incoming} heading={contractText("incoming")} newTab />
      </div>}
      {move.changes.length > 0 && <ol tabIndex={0}>
        {move.changes.map((change, index) => <li key={index}>
          <strong>{outline.get(change.source)?.number}. {targetTitle(change.source, move.proposed.clauses)}</strong>
          <div><del>{change.before}</del> → <ins>{change.after}</ins></div>
          {change.dependent && <span className="reference-card-label">{linkText("dependency.title")}</span>}
          <p>{change.passage}</p>
        </li>)}
      </ol>}
      <footer>
        <Button autoFocus disabled={stale} onClick={apply}>{t("confirmMove")}</Button>
        <Button variant="outline" onClick={cancel}>{t("cancel")}</Button>
      </footer>
    </aside>
  </dialog>
}
