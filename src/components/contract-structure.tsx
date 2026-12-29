// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { clauseOutline } from "@/lib/clause-hierarchy"
import { ArrowDown, ArrowUp, IndentDecrease, IndentIncrease } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { referenceRelationships, targetTitle, type ClauseId, type OrderedDraft } from "@/lib/contract"

export function ContractStructure({ draft, active, editable, open, move }: {
  draft: OrderedDraft; active: ClauseId; editable: boolean
  open: (id: ClauseId) => void; move: (id: ClauseId, direction: -1 | 1, changeDepth?: boolean) => void
}) {
  const t = useTranslations("outlineClause")
  const text = useTranslations("contractEditor.structure")
  function reorder(button: HTMLButtonElement, id: ClauseId, direction: -1 | 1, changeDepth = false) {
    const clause = button.closest("li")?.querySelector<HTMLButtonElement>(".structure-clause")
    move(id, direction, changeDepth)
    requestAnimationFrame(() => (button.disabled ? clause : button)?.focus({ preventScroll: true }))
  }

  return <section className="structure-view" aria-labelledby="structure-title">
    <div className="structure-sheet">
      <h2 id="structure-title">{text("title")}</h2>
      <ol className="structure-list">
        {[...clauseOutline(draft).values()].map(({ id, previous, next, parent, number, depth }) => {
          const label = targetTitle(id, draft.clauses)
          const outgoing = referenceRelationships(draft.clauses[id]).size
          return <li key={id} data-active={id === active || undefined}
            style={depth ? { marginInlineStart: Math.min(depth, 4) * 12 } : undefined}>
            <button type="button" className="structure-clause" aria-current={id === active ? "location" : undefined}
              onClick={() => open(id)}>
              <span className="structure-number">{number}</span><strong>{label}</strong>
              {outgoing > 0 && <span className="structure-references">{text("references", { count: outgoing })}</span>}
            </button>
            {editable && <div className="structure-move">
              <Button variant="ghost" size="icon-sm" type="button" aria-label={text("moveNamedUp", { title: label })}
                title={text("moveUp")} disabled={!previous} onClick={event => reorder(event.currentTarget, id, -1)}>
                <ArrowUp aria-hidden="true" />
              </Button>
              <Button variant="ghost" size="icon-sm" type="button" aria-label={text("moveNamedDown", { title: label })}
                title={text("moveDown")} disabled={!next} onClick={event => reorder(event.currentTarget, id, 1)}>
                <ArrowDown aria-hidden="true" />
              </Button>
              <Button variant="ghost" size="icon-sm" type="button" aria-label={t("promoteNamed", { title: label })}
                title={t("promoteNamed", { title: label })} disabled={!parent} onClick={event => reorder(event.currentTarget, id, -1, true)}>
                <IndentDecrease aria-hidden="true" />
              </Button>
              <Button variant="ghost" size="icon-sm" type="button" aria-label={t("nestNamed", { title: label })}
                title={t("nestNamed", { title: label })} disabled={!previous} onClick={event => reorder(event.currentTarget, id, 1, true)}>
                <IndentIncrease aria-hidden="true" />
              </Button>
            </div>}
          </li>
        })}
      </ol>
    </div>
  </section>
}
