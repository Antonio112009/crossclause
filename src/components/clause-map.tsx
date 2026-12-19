// SPDX-License-Identifier: AGPL-3.0-only
import { useState } from "react"
import { useTranslations } from "next-intl"
import { ChevronDown, Workflow } from "lucide-react"
import type { ClauseImpactPath } from "@/lib/clause-impact"
import { targetClause, targetLabel, targetTitle, type ClauseId, type OrderedDraft, type Target } from "@/lib/contract"

export function ClauseMap({ draft, current, incoming, outgoing, inspect, hidden }: {
  draft: OrderedDraft
  current: ClauseId
  incoming: ClauseImpactPath[]
  outgoing: Target[]
  inspect: (target: Target, source: HTMLButtonElement) => void
  hidden: boolean
}) {
  const t = useTranslations("editorInspector")
  const [expanded, setExpanded] = useState(false)
  const destinations = outgoing.filter(target => draft.clauses[targetClause(target)])
  const label = (target: Target) => targetLabel(target, draft.order) + " · " + targetTitle(target, draft.clauses)
  function node(target: Target, via?: ClauseId[]) {
    return <li key={target}>
      <button type="button" data-map-target={(via ? "in-" : "out-") + target} onClick={event => inspect(target, event.currentTarget)}>
        {label(target)}
        {via && via.length > 0 && <small>{t("via", { path: via.map(id => targetTitle(id, draft.clauses)).join(" → ") })}</small>}
      </button>
    </li>
  }

  return <section className="clause-map" hidden={hidden} aria-label={t("map")}>
    <button className="map-toggle" type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      <Workflow aria-hidden="true" size={16} />{t("map")}<ChevronDown aria-hidden="true" size={14} />
    </button>
    {expanded && !hidden && <div className="map-paths">
      {incoming.length > 0 && <>
        <p>{t("incoming")}</p>
        <ul>{incoming.map(({ clause, via }) => node(clause, via))}</ul>
      </>}
      <strong>{label(current)}</strong>
      {destinations.length > 0 && <>
        <p>{t("outgoing")}</p>
        <ul>{destinations.map(target => node(target))}</ul>
      </>}
      {!incoming.length && !destinations.length && <p>{t("noLinks")}</p>}
    </div>}
  </section>
}
