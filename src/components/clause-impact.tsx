// SPDX-License-Identifier: AGPL-3.0-only
import { useId } from "react"
import { clauseOutline } from "@/lib/clause-hierarchy"
import { ChevronRight, GitFork } from "lucide-react"
import { useTranslations } from "next-intl"
import { IncomingContractReferences, type PassageMark } from "@/components/contract-reference-lists"
import { useTargetLabel } from "@/components/use-target-label"
import type { ClauseImpactPath } from "@/lib/clause-impact"
import { dependentWording } from "@/lib/dependent-wording"
import type { IncomingReference } from "@/lib/contract-references"
import { referenceRelationships, targetClause, targetTitle, type ClauseId, type OrderedDraft } from "@/lib/contract"

export function ClauseImpact({ affected, draft, target, inspect, title, incoming, mark }: {
  affected: readonly ClauseImpactPath[]
  draft: OrderedDraft
  target: ClauseId
  inspect: (clause: ClauseId, parent: HTMLButtonElement) => void
  title?: string
  incoming: readonly IncomingReference[]
  mark: (clause: ClauseId) => PassageMark
}) {
  const t = useTranslations("clauseImpact")
  const contractText = useTranslations("contractReferences")
  const linkText = useTranslations("clauseLink.relationships")
  const targetLabel = useTargetLabel()
  const heading = useId()

  function describeDirectLink(clause: ClauseId) {
    const types = new Set([...referenceRelationships(draft.clauses[clause])]
      .filter(([destination]) => targetClause(destination) === target)
      .flatMap(([, relationships]) => [...relationships]))
    const descriptions = [...types].map(type => type === "cross-reference" ? t("direct") : linkText(type))
    const dependencies = new Set(dependentWording(draft.clauses[clause], clause).filter(passage => passage.target === target)
      .map(({ relationship }) => relationship))
    if (dependencies.size) descriptions.push(t("dependent"),
      ...[...dependencies].filter(type => type !== "cross-reference" && !types.has(type)).map(type => linkText(type)))
    return descriptions.join(" · ")
  }

  return <section className="clause-impact linked" aria-labelledby={heading}>
    <h4 id={heading} className="reference-heading"><GitFork size={15} aria-hidden="true" />{t("title", { count: affected.length + incoming.length })}</h4>
    {title && affected.length > 0 && <p className="reference-group">{contractText("thisContract", { title })}</p>}
    {affected.length > 0 && <ul>
      {affected.map(({ clause, via }) => <li key={clause}>
        <button type="button" className="reference-card" data-impact-target={clause} {...mark(clause)}
          data-indirect={via.length > 0 || undefined} onClick={event => inspect(clause, event.currentTarget)}>
          <span className="reference-card-label">{targetLabel(clause, clauseOutline(draft))}</span>
          <span className="reference-card-title">{targetTitle(clause, draft.clauses)}<ChevronRight size={16} aria-hidden="true" /></span>
          <span className="reference-card-label">{via.length
            ? t("via", { path: via.map(id => targetTitle(id, draft.clauses)).join(" → ") }) : describeDirectLink(clause)}</span>
        </button>
      </li>)}
    </ul>}
    <IncomingContractReferences references={incoming} heading={contractText("incoming")} mark={mark(target)} />
    {!affected.length && !incoming.length && <p className="empty-links">{t("empty")}</p>}
  </section>
}
