// SPDX-License-Identifier: AGPL-3.0-only
import { clauseOutline } from "@/lib/clause-hierarchy"
import { ArrowRight } from "lucide-react"
import { useTranslations } from "next-intl"
import { useTargetLabel } from "@/components/use-target-label"
import type { ClauseImpactPath } from "@/lib/clause-impact"
import { referenceRelationships, targetClause, targetTitle, type ClauseId, type OrderedDraft } from "@/lib/contract"

export function ClauseImpact({ affected, draft, target, inspect }: {
  affected: readonly ClauseImpactPath[]
  draft: OrderedDraft
  target: ClauseId
  inspect: (clause: ClauseId, parent: HTMLButtonElement) => void
}) {
  const t = useTranslations("clauseImpact")
  const linkText = useTranslations("clauseLink.relationships")
  const targetLabel = useTargetLabel()

  function describeDirectLink(clause: ClauseId) {
    const types = new Set([...referenceRelationships(draft.clauses[clause])]
      .filter(([destination]) => targetClause(destination) === target)
      .flatMap(([, relationships]) => [...relationships]))
    const descriptions = [...types].map(type => type === "cross-reference" ? t("direct") : linkText(type))
    return descriptions.join(" · ")
  }

  return <details className="clause-impact linked">
    <summary>{t("title", { count: affected.length })}</summary>
    {affected.length ? <ul>
      {affected.map(({ clause, via }) => <li key={clause}>
        <button type="button" className="reference-card" data-impact-target={clause}
          onClick={event => inspect(clause, event.currentTarget)}>
          <span className="reference-card-label">{targetLabel(clause, clauseOutline(draft))}</span>
          <span className="reference-card-title">{targetTitle(clause, draft.clauses)}<ArrowRight size={16} aria-hidden="true" /></span>
          <span className="reference-card-label">{via.length
            ? t("via", { path: via.map(id => targetTitle(id, draft.clauses)).join(" → ") }) : describeDirectLink(clause)}</span>
        </button>
      </li>)}
    </ul> : <p className="empty-links">{t("empty")}</p>}
  </details>
}
