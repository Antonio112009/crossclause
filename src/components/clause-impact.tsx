// SPDX-License-Identifier: AGPL-3.0-only
import { ArrowRight } from "lucide-react"
import type { ClauseImpactPath } from "@/lib/clause-impact"
import { targetLabel, targetTitle, type ClauseId, type OrderedDraft } from "@/lib/contract"

export function ClauseImpact({ affected, draft, inspect }: {
  affected: readonly ClauseImpactPath[]
  draft: OrderedDraft
  inspect: (clause: ClauseId, parent: HTMLButtonElement) => void
}) {
  return <details className="clause-impact linked">
    <summary>Affected clauses ({affected.length})</summary>
    {affected.length ? <ul>
      {affected.map(({ clause, via }) => <li key={clause}>
        <button type="button" className="reference-card" data-impact-target={clause}
          onClick={event => inspect(clause, event.currentTarget)}>
          <span className="reference-card-label">{targetLabel(clause, draft.order)}</span>
          <span className="reference-card-title">{targetTitle(clause, draft.clauses)}<ArrowRight size={16} aria-hidden="true" /></span>
          <span className="reference-card-label">{via.length
            ? `Via ${via.map(id => targetTitle(id, draft.clauses)).join(" → ")}` : "Direct reference"}</span>
        </button>
      </li>)}
    </ul> : <p className="empty-links">No explicit references point to this clause.</p>}
  </details>
}
