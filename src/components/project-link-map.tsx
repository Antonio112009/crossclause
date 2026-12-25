// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react"
import Link from "next/link"
import { CircleAlert } from "lucide-react"
import { useTranslations } from "next-intl"
import { LinkMapPanel, LinkTypeFilter } from "@/components/link-map-panel"
import { buttonVariants } from "@/components/ui/button"
import type { ReferenceRelationship } from "@/lib/contract"
import { currentChain, linkTypes } from "@/lib/link-map"
import { affectedNodes, type NodeKey, type ProjectMap, type ProjectMapLink } from "@/lib/project-link-map"

const columnWidth = 236
const columnGap = 64
const rowHeight = 56
const headerHeight = 64
// Room before the first column for arrows between its own clauses.
const margin = 40

type Place = { column: number; row: number }

function arrow(from: Place, to: Place) {
  const left = ({ column }: Place) => margin + column * (columnWidth + columnGap)
  const middle = ({ row }: Place) => headerHeight + row * rowHeight + rowHeight / 2
  // Links leave below the middle of a row and arrive above it, so a pair of opposite links stays distinct.
  const start = middle(from) + 6
  const end = middle(to) - 6
  if (from.column === to.column) {
    const edge = left(from)
    const bend = edge - Math.min(margin - 6, 22 + Math.abs(to.row - from.row) * 9)
    return { line: `M ${edge} ${start} C ${bend} ${start}, ${bend} ${end}, ${edge - 7} ${end}`, head: `M ${edge} ${end} l -8 -4 v 8 z` }
  }
  const forward = to.column > from.column
  const direction = forward ? 1 : -1
  const source = left(from) + (forward ? columnWidth : 0)
  const target = left(to) + (forward ? 0 : columnWidth)
  const bend = columnGap / 2 * direction
  const head = `M ${target} ${end} l ${-8 * direction} -4 v 8 z`
  if (Math.abs(to.column - from.column) > 1) {
    // Pass above the clauses in between, so the link does not appear to start or end at one of them.
    const lane = headerHeight - 4
    return { head, line: `M ${source} ${start} C ${source + bend} ${start}, ${source} ${lane}, ${source + bend} ${lane} H ${target - bend} ` +
      `C ${target} ${lane}, ${target - bend} ${end}, ${target - 7 * direction} ${end}` }
  }
  return {
    head,
    line: `M ${source} ${start} C ${source + bend} ${start}, ${target - bend} ${end}, ${target - 7 * direction} ${end}`,
  }
}

export function ProjectLinkMap({ map: { contracts, links, unresolved }, start }: { map: ProjectMap; start?: NodeKey }) {
  const t = useTranslations("linkMap")
  const text = useTranslations("projectLinkMap")
  const canvas = useRef<HTMLDivElement>(null)
  const clauses = useMemo(() => new Map(contracts.flatMap(contract => contract.nodes.map(node => [node.key, { ...node, contract }] as const))), [contracts])
  const linked = useMemo(() => new Set([...links.flatMap(link => [link.from, link.to]), ...unresolved.map(link => link.from)]), [links, unresolved])
  const initial = start && clauses.has(start) ? start : links[0]?.from ?? unresolved[0]?.from ?? clauses.keys().next().value
  const [selected, setSelected] = useState<NodeKey[]>(initial ? [initial] : [])
  const [pointed, setPointed] = useState<NodeKey>()
  const [all, setAll] = useState(false)
  const [hidden, setHidden] = useState<ReadonlySet<ReferenceRelationship>>(new Set())
  const valid = currentChain(selected, [...clauses.keys()], links)
  const chain = valid.length || !initial ? valid : [initial]
  const last = chain.at(-1)
  const affected = useMemo(() => last ? affectedNodes(last, links) : [], [last, links])

  useEffect(() => {
    canvas.current?.querySelector('[aria-current="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" })
  }, [])

  if (!last) return <p className="projects-empty">{text("noContracts")}</p>

  const affectedBy = new Map(affected.map(path => [path.id, path.via.length ? "indirect" : "direct"] as const))
  const incomplete = new Set(unresolved.map(link => link.from))
  const presentTypes = linkTypes.filter(type => links.some(link => link.types.includes(type)))
  const shown = links.flatMap(link => {
    const type = link.types.find(type => !hidden.has(type))
    return type ? [{ ...link, type }] : []
  })
  const next = shown.filter(link => link.from === last && !chain.includes(link.to))
  const columns = contracts.map(contract => ({ ...contract, nodes: all ? contract.nodes
    : contract.nodes.filter(node => linked.has(node.key) || chain.includes(node.key)) })).filter(contract => contract.nodes.length)
  const unlinked = contracts.filter(contract => !columns.some(column => column.id === contract.id))
  const places = new Map(columns.flatMap(({ nodes }, column) => nodes.map((node, row) => [node.key, { column, row }] as const)))
  const width = margin + columns.length * (columnWidth + columnGap) - columnGap
  const height = headerHeight + Math.max(...columns.map(column => column.nodes.length)) * rowHeight

  function info(key: NodeKey) {
    const { title, code, number, text: wording, contract } = clauses.get(key)!
    return { title, code, text: wording, label: text("place", { contract: contract.title, number }) }
  }

  function between(from: NodeKey, to: NodeKey) {
    return links.find(link => link.from === from && link.to === to)
  }

  function lineState({ from, to }: ProjectMapLink) {
    if (chain.some((key, index) => key === from && chain[index + 1] === to)) return "chain"
    const centre = pointed ?? last
    return from === centre || to === centre ? "near" : undefined
  }

  function moveFocus(event: KeyboardEvent<HTMLButtonElement>, { column, row }: Place) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const destination = { ArrowUp: [column, row - 1], ArrowDown: [column, row + 1], ArrowLeft: [column - 1, row], ArrowRight: [column + 1, row],
      Home: [column, 0], End: [column, Infinity] }[event.key]
    if (!destination) return
    event.preventDefault()
    const buttons = canvas.current?.querySelectorAll("ol")[destination[0]]?.querySelectorAll("button")
    buttons?.[Math.max(0, Math.min(destination[1], buttons.length - 1))]?.focus()
  }

  return <section className="link-map project-map" aria-label={text("title")}>
    <header className="link-map-header">
      <p>{text("summary", { contracts: contracts.length, links: links.length })}</p>
      <label className="project-map-all"><input type="checkbox" checked={all} onChange={() => setAll(!all)} /> {text("all")}</label>
      <LinkTypeFilter types={presentTypes} hidden={hidden} change={setHidden} />
    </header>

    <div className="link-map-canvas" ref={canvas}>
      {unresolved.length > 0 && <div className="link-map-warning" role="group" aria-label={t("unresolvedTitle")}>
        <p><CircleAlert size={16} aria-hidden="true" />{text("unresolved", { count: unresolved.length })}</p>
        <ul>{unresolved.map(({ from, target, wording }) => <li key={`${from} ${target}`}>
          <Link href={clauses.get(from)!.href} prefetch={false}>{info(from).label} · {info(from).title}</Link>
          {wording && <span> {t("missingWording", { wording })}</span>}
        </li>)}</ul>
      </div>}
      {links.length === 0 ? <p className="link-map-empty">{text("noLinks")}</p> : <p className="link-map-guide">{t("guide")}</p>}
      <div className="project-map-graph" role="group" aria-label={text("canvas")} style={{ width, height }}>
        <svg className="link-map-lines" width={width} height={height} aria-hidden="true">
          {shown.map(link => {
            const { line, head } = arrow(places.get(link.from)!, places.get(link.to)!)
            return <g key={`${link.from} ${link.to}`} data-state={lineState(link)}>
              <path className="link-map-line" data-type={link.type} d={line} /><path className="link-map-head" d={head} />
            </g>
          })}
        </svg>
        {columns.map((contract, column) => <section key={contract.id} className="project-map-contract" aria-label={contract.title}
          style={{ left: margin + column * (columnWidth + columnGap), width: columnWidth }}>
          <header style={{ height: headerHeight }}>
            <h2><Link href={contract.href} prefetch={false} title={contract.title}>{contract.title}</Link></h2>
            {contract.project !== undefined && <p title={contract.project}>{text("otherProject", { project: contract.project })}</p>}
          </header>
          <ol>
            {contract.nodes.map((node, row) => {
              const position = chain.indexOf(node.key)
              const impact = affectedBy.get(node.key)
              return <li key={node.key} style={{ height: rowHeight }}>
                <button type="button" className="link-map-node" title={node.title} data-step={position >= 0 || undefined} data-affected={impact}
                  aria-current={node.key === last ? "true" : undefined} onClick={() => setSelected([node.key])}
                  onKeyDown={event => moveFocus(event, { column, row })}
                  onMouseEnter={() => setPointed(node.key)} onMouseLeave={() => setPointed(undefined)}
                  onFocus={() => setPointed(node.key)} onBlur={() => setPointed(undefined)}>
                  <span className="link-map-number">{node.number}</span>
                  <span className="project-map-name">
                    <strong>{node.title}</strong>
                    {impact && <span className="link-map-impact">{t(impact)}</span>}
                  </span>
                  {incomplete.has(node.key) && <CircleAlert className="link-map-broken" size={16} role="img" aria-label={t("hasUnresolved")} />}
                  {position >= 0 && <span className="link-map-position" aria-label={t("step", { number: position + 1 })}>{position + 1}</span>}
                </button>
              </li>
            })}
          </ol>
        </section>)}
      </div>
      {unlinked.length > 0 && <p className="link-map-empty">{text("unlinked", { count: unlinked.length, titles: unlinked.map(contract => contract.title).join(", ") })}</p>}
    </div>

    <LinkMapPanel chain={chain} changeChain={setSelected} info={info} next={next} affected={affected}
      filtering={presentTypes.some(type => hidden.has(type))} typesBetween={(from, to) => between(from, to)?.types ?? []}
      quote={(from, to) => between(from, to)?.quote}
      open={key => <Link className={buttonVariants({ size: "sm", variant: "outline" })} href={clauses.get(key)!.href} prefetch={false}
        aria-label={t("openNamed", { title: clauses.get(key)!.title })}>{t("open")}</Link>} />
  </section>
}
