// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useRef, type ReactNode } from "react"
import { ArrowRight } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import type { ReferenceRelationship } from "@/lib/contract"
import type { LinkQuote } from "@/lib/link-map"

export type LinkMapClause = { title: string; label: string; code: string; text: string }

const shortExcerpt = 160

export function LinkTypeFilter({ types, hidden, change }: {
  types: ReferenceRelationship[]
  hidden: ReadonlySet<ReferenceRelationship>
  change: (hidden: ReadonlySet<ReferenceRelationship>) => void
}) {
  const t = useTranslations("linkMap")
  const typeText = useTranslations("clauseLink.relationships")
  if (!types.length) return null

  function toggle(type: ReferenceRelationship) {
    const next = new Set(hidden)
    if (!next.delete(type)) next.add(type)
    change(next)
  }

  return <fieldset className="link-map-types">
    <legend className="sr-only">{t("types")}</legend>
    {types.map(type => <label key={type}>
      <input type="checkbox" checked={!hidden.has(type)} onChange={() => toggle(type)} />
      <svg width="26" height="8" aria-hidden="true"><line className="link-map-line" data-type={type} x1="0" x2="26" y1="4" y2="4" /></svg>
      {typeText(type)}
    </label>)}
  </fieldset>
}

export function LinkMapPanel<Id extends string>({ chain, changeChain, info, typesBetween, quote, next, affected, filtering, open }: {
  chain: Id[]
  changeChain: (chain: Id[]) => void
  info: (id: Id) => LinkMapClause
  typesBetween: (from: Id, to: Id) => ReferenceRelationship[]
  quote: (from: Id, to: Id) => LinkQuote | undefined
  next: { to: Id; types: ReferenceRelationship[] }[]
  affected: { id: Id; via: Id[] }[]
  filtering: boolean
  open: (id: Id) => ReactNode
}) {
  const t = useTranslations("linkMap")
  const typeText = useTranslations("clauseLink.relationships")
  const impactText = useTranslations("clauseImpact")
  const heading = useRef<HTMLHeadingElement>(null)
  const typeNames = (types: ReferenceRelationship[]) => types.map(type => typeText(type)).join(" · ")

  function change(steps: Id[]) {
    changeChain(steps)
    // The pressed control can disappear with the previous step.
    heading.current?.focus({ preventScroll: true })
  }

  function step(id: Id, index: number) {
    const { title, label, code, text } = info(id)
    const following = chain[index + 1]
    const words = following && quote(id, following)
    const types = following ? typesBetween(id, following) : []
    return <li key={id} className="link-map-step" aria-current={following ? undefined : "step"}>
      <p className="link-map-meta">{label} · <span className="clause-code">{code}</span></p>
      <h4>{title}</h4>
      {words ? <p className="link-map-quote">{words.before}<mark>{words.words}</mark>{words.after}</p>
        : <p className="link-map-quote">{text ? text.length > shortExcerpt ? text.slice(0, shortExcerpt) + "…" : text : t("noWording")}</p>}
      <div className="link-map-step-actions">
        {open(id)}
        {following && <Button size="sm" variant="ghost" aria-label={t("returnNamed", { title })}
          onClick={() => change(chain.slice(0, index + 1))}>{t("return")}</Button>}
      </div>
      {types.length > 0 && <p className="link-map-relation">{t("then", { types: typeNames(types) })}</p>}
    </li>
  }

  return <aside className="link-map-panel" aria-label={t("panel")}>
    <h3 ref={heading} tabIndex={-1}>{t("chain", { title: info(chain[0]).title })}</h3>
    <ol className="link-map-steps" aria-label={t("steps")}>{chain.map(step)}</ol>
    <section aria-label={t("next")}>
      <h4>{t("next")}</h4>
      {next.length ? next.map(link => <button key={link.to} type="button" className="reference-card" onClick={() => change([...chain, link.to])}>
        <span className="reference-card-label">{info(link.to).label} · {typeNames(link.types)}</span>
        <span className="reference-card-title">{info(link.to).title}<ArrowRight size={16} aria-hidden="true" /></span>
      </button>) : <p className="empty-links">{t("noNext")}</p>}
    </section>
    <section aria-label={t("affected")}>
      <h4>{t("affectedCount", { count: affected.length })}</h4>
      {filtering && affected.length > 0 && <p className="link-map-note">{t("allTypes")}</p>}
      {affected.length ? <ul className="link-map-affected">{affected.map(({ id, via }) => <li key={id}>
        <button type="button" className="reference-card" onClick={() => change([id])}>
          <span className="reference-card-label">{info(id).label} · {t(via.length ? "indirect" : "direct")}</span>
          <span className="reference-card-title">{info(id).title}</span>
          {via.length > 0 && <span className="reference-card-label">{impactText("via", { path: via.map(step => info(step).title).join(" → ") })}</span>}
        </button>
      </li>)}</ul> : <p className="empty-links">{impactText("empty")}</p>}
    </section>
  </aside>
}
