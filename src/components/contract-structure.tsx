// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { ArrowDown, ArrowUp } from "lucide-react"
import { Button } from "@/components/ui/button"
import { referenceRelationships, targetTitle, type ClauseId, type OrderedDraft } from "@/lib/contract"

export function ContractStructure({ draft, active, editable, open, move }: {
  draft: OrderedDraft; active: ClauseId; editable: boolean
  open: (id: ClauseId) => void; move: (id: ClauseId, direction: -1 | 1) => void
}) {
  function reorder(button: HTMLButtonElement, id: ClauseId, direction: -1 | 1) {
    const clause = button.closest("li")?.querySelector<HTMLButtonElement>(".structure-clause")
    move(id, direction)
    requestAnimationFrame(() => (button.disabled ? clause : button)?.focus({ preventScroll: true }))
  }

  return <section className="structure-view" aria-labelledby="structure-title">
    <div className="structure-sheet">
      <h2 id="structure-title">Contract structure</h2>
      <ol className="structure-list">
        {draft.order.map((id, index) => {
          const label = targetTitle(id, draft.clauses)
          const outgoing = referenceRelationships(draft.clauses[id]).size
          return <li key={id} data-active={id === active || undefined}>
            <button type="button" className="structure-clause" aria-current={id === active ? "location" : undefined}
              onClick={() => open(id)}>
              <span className="structure-number">{index + 1}</span><strong>{label}</strong>
              {outgoing > 0 && <span className="structure-references">{outgoing} {outgoing === 1 ? "reference" : "references"}</span>}
            </button>
            {editable && <div className="structure-move">
              <Button variant="ghost" size="icon-sm" type="button" aria-label={"Move " + label + " up"}
                title="Move clause up" disabled={index === 0} onClick={event => reorder(event.currentTarget, id, -1)}>
                <ArrowUp aria-hidden="true" />
              </Button>
              <Button variant="ghost" size="icon-sm" type="button" aria-label={"Move " + label + " down"}
                title="Move clause down" disabled={index + 1 === draft.order.length} onClick={event => reorder(event.currentTarget, id, 1)}>
                <ArrowDown aria-hidden="true" />
              </Button>
            </div>}
          </li>
        })}
      </ol>
    </div>
  </section>
}
