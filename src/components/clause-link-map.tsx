// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react"
import { ArrowLeft, ArrowRight, CircleAlert } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { useTargetLabel } from "@/components/use-target-label"
import { clauseCodes } from "@/lib/clause-code"
import { clauseOutline } from "@/lib/clause-hierarchy"
import { clauseImpact } from "@/lib/clause-impact"
import { excerpt, targetTitle, type ClauseId, type OrderedDraft, type ReferenceRelationship } from "@/lib/contract"
import { currentChain, linkExcerpt, linkMap, linkTypes, type MapLink } from "@/lib/link-map"

const rowHeight = 52
const arcWidth = 116
const shortExcerpt = 160

function arc(from: number, to: number) {
  // Links leave below the middle of a row and arrive above it, so a pair of opposite links stays distinct.
  const start = from * rowHeight + rowHeight / 2 + 6
  const end = to * rowHeight + rowHeight / 2 - 6
  const bend = arcWidth - Math.min(arcWidth - 6, 26 + Math.abs(to - from) * 11)
  return {
    line: `M ${arcWidth} ${start} C ${bend} ${start}, ${bend} ${end}, ${arcWidth - 7} ${end}`,
    head: `M ${arcWidth} ${end} l -8 -4 v 8 z`,
  }
}

export function ClauseLinkMap({ draft, start, open, close }: {
  draft: OrderedDraft
  start: ClauseId
  open: (clause: ClauseId) => void
  close: () => void
}) {
  const t = useTranslations("linkMap")
  const typeText = useTranslations("clauseLink.relationships")
  const impactText = useTranslations("clauseImpact")
  const targetLabel = useTargetLabel()
  const titleId = useId()
  const nodes = useRef<HTMLOListElement>(null)
  const chainHeading = useRef<HTMLHeadingElement>(null)
  const [selected, setSelected] = useState<ClauseId[]>([start])
  const [pointed, setPointed] = useState<ClauseId>()
  const [hidden, setHidden] = useState<ReadonlySet<ReferenceRelationship>>(new Set())
  const outline = useMemo(() => clauseOutline(draft), [draft])
  const codes = useMemo(() => clauseCodes(draft.order), [draft.order])
  const { links, unresolved } = useMemo(() => linkMap(draft), [draft])
  const valid = currentChain(selected, draft.order, links)
  const chain = valid.length ? valid : [draft.order[0]]
  const last = chain.at(-1)!
  const affected = useMemo(() => clauseImpact(draft, last), [draft, last])
  const affectedBy = new Map(affected.map(path => [path.clause, path.via.length ? "indirect" : "direct"] as const))
  const incomplete = new Set(unresolved.map(link => link.from))
  const presentTypes = linkTypes.filter(type => links.some(link => link.types.includes(type)))
  const shown = links.flatMap(link => {
    const type = link.types.find(type => !hidden.has(type))
    return type ? [{ ...link, type }] : []
  })
  const next = shown.filter(link => link.from === last && !chain.includes(link.to))
  const filtering = presentTypes.some(type => hidden.has(type))

  useEffect(() => {
    const current = nodes.current?.querySelector<HTMLButtonElement>('[aria-current="true"]')
    current?.scrollIntoView({ block: "center" })
    const focused = document.activeElement
    if (!focused || focused === document.body || focused.closest("[inert]")) current?.focus({ preventScroll: true })
  }, [])

  function title(id: ClauseId) {
    return targetTitle(id, draft.clauses)
  }

  function changeChain(steps: ClauseId[]) {
    setSelected(steps)
    // The pressed control can disappear with the previous step.
    chainHeading.current?.focus({ preventScroll: true })
  }

  function toggleType(type: ReferenceRelationship) {
    const types = new Set(hidden)
    if (!types.delete(type)) types.add(type)
    setHidden(types)
  }

  function moveFocus(event: KeyboardEvent<HTMLOListElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("button")]
    const position = buttons.indexOf(event.target as HTMLButtonElement)
    const destination = { ArrowUp: position - 1, ArrowDown: position + 1, Home: 0, End: buttons.length - 1 }[event.key]
    if (position < 0 || destination === undefined) return
    event.preventDefault()
    buttons[Math.max(0, Math.min(destination, buttons.length - 1))]?.focus()
  }

  function lineState({ from, to }: MapLink) {
    if (chain.some((id, index) => id === from && chain[index + 1] === to)) return "chain"
    const centre = pointed ?? last
    return from === centre || to === centre ? "near" : undefined
  }

  function step(id: ClauseId, index: number) {
    const following = chain[index + 1]
    const body = draft.clauses[id]
    const quote = following && linkExcerpt(body, following, outline)
    const text = quote ? "" : excerpt(body, outline).trim()
    const link = following && links.find(link => link.from === id && link.to === following)
    return <li key={id} className="link-map-step" aria-current={id === last ? "step" : undefined}>
      <p className="link-map-meta">{targetLabel(id, outline)} · <span className="clause-code">{codes.get(id)}</span></p>
      <h4>{title(id)}</h4>
      {quote ? <p className="link-map-quote">{quote.before}<mark>{quote.words}</mark>{quote.after}</p>
        : <p className="link-map-quote">{text ? text.length > shortExcerpt ? text.slice(0, shortExcerpt) + "…" : text : t("noWording")}</p>}
      <div className="link-map-step-actions">
        <Button size="sm" variant="outline" aria-label={t("openNamed", { title: title(id) })} onClick={() => open(id)}>{t("open")}</Button>
        {following && <Button size="sm" variant="ghost" aria-label={t("returnNamed", { title: title(id) })}
          onClick={() => changeChain(chain.slice(0, index + 1))}>{t("return")}</Button>}
      </div>
      {link && <p className="link-map-relation">{t("then", { types: link.types.map(type => typeText(type)).join(" · ") })}</p>}
    </li>
  }

  return <section className="link-map" aria-labelledby={titleId}>
    <header className="link-map-header">
      <Button size="sm" variant="outline" onClick={close}><ArrowLeft aria-hidden="true" />{t("close")}</Button>
      <h2 id={titleId}>{t("title")}</h2>
      <p>{t("summary", { clauses: draft.order.length, links: links.length })}</p>
      {presentTypes.length > 0 && <fieldset className="link-map-types">
        <legend className="sr-only">{t("types")}</legend>
        {presentTypes.map(type => <label key={type}>
          <input type="checkbox" checked={!hidden.has(type)} onChange={() => toggleType(type)} />
          <svg width="26" height="8" aria-hidden="true"><line className="link-map-line" data-type={type} x1="0" x2="26" y1="4" y2="4" /></svg>
          {typeText(type)}
        </label>)}
      </fieldset>}
    </header>

    <div className="link-map-canvas">
      {unresolved.length > 0 && <div className="link-map-warning" role="group" aria-label={t("unresolvedTitle")}>
        <p><CircleAlert size={16} aria-hidden="true" />{t("unresolved", { count: unresolved.length })}</p>
        <ul>{unresolved.map(({ from, target, wording }) => <li key={`${from}:${target}`}>
          <button type="button" onClick={() => open(from)}>{targetLabel(from, outline)} · {title(from)}</button>
          {wording && <span> {t("missingWording", { wording })}</span>}
        </li>)}</ul>
      </div>}
      {links.length === 0 && <p className="link-map-empty">{t("noLinks")}</p>}
      <div className="link-map-graph">
        <svg className="link-map-lines" width={arcWidth} height={draft.order.length * rowHeight} aria-hidden="true">
          {shown.map(link => {
            const { line, head } = arc(outline.get(link.from)!.start, outline.get(link.to)!.start)
            return <g key={`${link.from}:${link.to}`} data-state={lineState(link)}>
              <path className="link-map-line" data-type={link.type} d={line} /><path className="link-map-head" d={head} />
            </g>
          })}
        </svg>
        <ol ref={nodes} className="link-map-nodes" aria-label={t("clauses")} onKeyDown={moveFocus}>
          {[...outline.values()].map(({ id, number, depth }) => {
            const position = chain.indexOf(id)
            const impact = affectedBy.get(id)
            return <li key={id} style={{ height: rowHeight }}>
              <button type="button" className="link-map-node" title={title(id)} data-step={position >= 0 || undefined} data-affected={impact}
                aria-current={id === last ? "true" : undefined} style={depth ? { paddingInlineStart: 12 + Math.min(depth, 4) * 12 } : undefined}
                onClick={() => setSelected([id])} onMouseEnter={() => setPointed(id)} onMouseLeave={() => setPointed(undefined)}
                onFocus={() => setPointed(id)} onBlur={() => setPointed(undefined)}>
                <span className="link-map-number">{number}</span>
                <strong>{title(id)}</strong>
                {incomplete.has(id) && <CircleAlert className="link-map-broken" size={16} role="img" aria-label={t("hasUnresolved")} />}
                {impact && <span className="link-map-impact">{t(impact)}</span>}
                {position >= 0 && <span className="link-map-position" aria-label={t("step", { number: position + 1 })}>{position + 1}</span>}
              </button>
            </li>
          })}
        </ol>
      </div>
    </div>

    <aside className="link-map-panel" aria-label={t("panel")}>
      <h3 ref={chainHeading} tabIndex={-1}>{t("chain", { title: title(chain[0]) })}</h3>
      <ol className="link-map-steps" aria-label={t("steps")}>{chain.map(step)}</ol>
      <section aria-label={t("next")}>
        <h4>{t("next")}</h4>
        {next.length ? next.map(link => <button key={link.to} type="button" className="reference-card" onClick={() => changeChain([...chain, link.to])}>
          <span className="reference-card-label">{targetLabel(link.to, outline)} · {link.types.map(type => typeText(type)).join(" · ")}</span>
          <span className="reference-card-title">{title(link.to)}<ArrowRight size={16} aria-hidden="true" /></span>
        </button>) : <p className="empty-links">{t("noNext")}</p>}
      </section>
      <section aria-label={t("affected")}>
        <h4>{t("affectedCount", { count: affected.length })}</h4>
        {filtering && affected.length > 0 && <p className="link-map-note">{t("allTypes")}</p>}
        {affected.length ? <ul className="link-map-affected">{affected.map(({ clause, via }) => <li key={clause}>
          <button type="button" className="reference-card" onClick={() => changeChain([clause])}>
            <span className="reference-card-label">{targetLabel(clause, outline)} · {t(via.length ? "indirect" : "direct")}</span>
            <span className="reference-card-title">{title(clause)}</span>
            {via.length > 0 && <span className="reference-card-label">{impactText("via", { path: via.map(title).join(" → ") })}</span>}
          </button>
        </li>)}</ul> : <p className="empty-links">{impactText("empty")}</p>}
      </section>
    </aside>
  </section>
}
