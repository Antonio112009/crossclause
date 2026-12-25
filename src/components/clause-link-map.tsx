// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react"
import { ArrowLeft, CircleAlert } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button, buttonVariants } from "@/components/ui/button"
import { LinkMapPanel, LinkTypeFilter, type LinkMapClause } from "@/components/link-map-panel"
import { useTargetLabel } from "@/components/use-target-label"
import { clauseCodes } from "@/lib/clause-code"
import { clauseOutline } from "@/lib/clause-hierarchy"
import { clauseImpact } from "@/lib/clause-impact"
import { excerpt, targetTitle, type ClauseId, type OrderedDraft, type ReferenceRelationship } from "@/lib/contract"
import { currentChain, linkExcerpt, linkMap, linkTypes, type MapLink } from "@/lib/link-map"

const rowHeight = 52
const arcWidth = 116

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

export function ClauseLinkMap({ draft, start, projectMap, open, close }: {
  draft: OrderedDraft
  start: ClauseId
  /** The project map's address, started from this contract. */
  projectMap?: string
  open: (clause: ClauseId) => void
  close: () => void
}) {
  const t = useTranslations("linkMap")
  const targetLabel = useTargetLabel()
  const titleId = useId()
  const nodes = useRef<HTMLOListElement>(null)
  const [selected, setSelected] = useState<ClauseId[]>([start])
  const [pointed, setPointed] = useState<ClauseId>()
  const [hidden, setHidden] = useState<ReadonlySet<ReferenceRelationship>>(new Set())
  const outline = useMemo(() => clauseOutline(draft), [draft])
  const codes = useMemo(() => clauseCodes(draft.order), [draft.order])
  const { links, unresolved } = useMemo(() => linkMap(draft), [draft])
  const valid = currentChain(selected, draft.order, links)
  const chain = valid.length ? valid : [draft.order[0]]
  const last = chain.at(-1)!
  const affected = useMemo(() => clauseImpact(draft, last).map(({ clause, via }) => ({ id: clause, via })), [draft, last])
  const affectedBy = new Map(affected.map(path => [path.id, path.via.length ? "indirect" : "direct"] as const))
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

  function info(id: ClauseId): LinkMapClause {
    return { title: title(id), label: targetLabel(id, outline), code: codes.get(id)!, text: excerpt(draft.clauses[id], outline).trim() }
  }

  return <section className="link-map" aria-labelledby={titleId}>
    <header className="link-map-header">
      <Button size="sm" variant="outline" onClick={close}><ArrowLeft aria-hidden="true" />{t("close")}</Button>
      <h2 id={titleId}>{t("title")}</h2>
      <p>{t("summary", { clauses: draft.order.length, links: links.length })}</p>
      {projectMap && <a className={buttonVariants({ size: "sm", variant: "ghost" })} href={`${projectMap}&${new URLSearchParams({ clause: last })}`}
        target="_blank" rel="noreferrer">{t("wholeProject")}</a>}
      <LinkTypeFilter types={presentTypes} hidden={hidden} change={setHidden} />
    </header>

    <div className="link-map-canvas">
      {unresolved.length > 0 && <div className="link-map-warning" role="group" aria-label={t("unresolvedTitle")}>
        <p><CircleAlert size={16} aria-hidden="true" />{t("unresolved", { count: unresolved.length })}</p>
        <ul>{unresolved.map(({ from, target, wording }) => <li key={`${from}:${target}`}>
          <button type="button" onClick={() => open(from)}>{targetLabel(from, outline)} · {title(from)}</button>
          {wording && <span> {t("missingWording", { wording })}</span>}
        </li>)}</ul>
      </div>}
      {links.length === 0 ? <p className="link-map-empty">{t("noLinks")}</p> : <p className="link-map-guide">{t("guide")}</p>}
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

    <LinkMapPanel chain={chain} changeChain={setSelected} info={info} next={next} affected={affected} filtering={filtering}
      typesBetween={(from, to) => links.find(link => link.from === from && link.to === to)?.types ?? []}
      quote={(from, to) => linkExcerpt(draft.clauses[from], to, outline)}
      open={id => <Button size="sm" variant="outline" aria-label={t("openNamed", { title: title(id) })} onClick={() => open(id)}>{t("open")}</Button>} />
  </section>
}
