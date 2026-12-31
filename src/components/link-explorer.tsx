// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react"
import dynamic from "next/dynamic"
import { Network, ArrowLeft, CircleAlert, Focus, GitFork, ListChecks, ScanText, Search, X } from "lucide-react"
import { useTranslations } from "next-intl"
import { Button } from "@/components/ui/button"
import { LinkFlow } from "@/components/link-flow"
import { matchesClauseCode } from "@/lib/clause-code"
import type { ReferenceRelationship } from "@/lib/contract"
import { linkTypes, type LinkQuote } from "@/lib/link-map"
import { affectedNodes, type NodeKey, type ProjectMap, type ProjectMapLink } from "@/lib/project-link-map"

const ReferenceGraph = dynamic(() => import("./reference-graph"))

const context = 50
type LinkKind = ReferenceRelationship | "semantic"
const kinds: LinkKind[] = [...linkTypes, "semantic"]
function hasKind(link: ProjectMapLink, kind: LinkKind) {
  return kind === "semantic" ? !!link.semantic : link.types.includes(kind)
}

/** Shortens the text around a link without cutting a word. */
function Quote({ before, words, after }: LinkQuote) {
  const start = before.length > context ? "… " + before.slice(-context).replace(/^\S*\s+/, "") : before
  const end = after.length > context ? after.slice(0, context).replace(/\s+\S*$/, "") + " …" : after
  return <span className="link-quote">{start}<mark>{words}</mark>{end}</span>
}

/** Shows one clause between the clauses it relies on and the clauses that depend on it. Choosing a neighbour puts it in the middle. */
export function LinkExplorer({ map, start, own, listed = map.contracts, header, note, open, discuss, refresh, focusStart = false, compare }: {
  map: ProjectMap
  start?: NodeKey
  /** The contract on screen, which needs no name beside its clauses. */
  own?: string
  listed?: ProjectMap["contracts"]
  header?: (key: NodeKey | undefined) => ReactNode
  note?: ReactNode
  discuss?: (key: NodeKey) => void
  refresh?: () => void
  open: (key: NodeKey, title: string) => ReactNode
  focusStart?: boolean
  compare?: boolean
}) {
  const { contracts, links, unresolved } = map
  const [graph, setGraph] = useState(true)
  const [initialTrial, setInitialTrial] = useState<NodeKey | undefined>(compare ? start : undefined)
  const trialText = useTranslations("wordingTrial")
  const t = useTranslations("linkMap")
  const typeText = useTranslations("clauseLink.relationships")
  const impactText = useTranslations("clauseImpact")
  const list = useRef<HTMLElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const [query, setQuery] = useState("")
  const heading = useRef<HTMLHeadingElement>(null)
  const view = useRef<HTMLDivElement>(null)
  const clauses = useMemo(() => new Map(contracts.flatMap(contract => contract.nodes.map(node => [node.key, { ...node, contract }] as const))), [contracts])
  const counts = useMemo(() => {
    const counts = new Map<NodeKey, number>()
    for (const { from, to } of links) for (const key of [from, to]) counts.set(key, (counts.get(key) ?? 0) + 1)
    return counts
  }, [links])
  const present = useMemo(() => kinds.filter(type => links.some(link => hasKind(link, type))), [links])
  const [chosen, setChosen] = useState<LinkKind>()
  // The last link of the chosen type can leave the map while it is open.
  const filter = chosen && present.length > 1 && present.includes(chosen) ? chosen : undefined
  const [visited, setVisited] = useState<NodeKey[]>(start ? [start] : [])
  // Clauses can leave the map while it is open.
  const trail = visited.filter(key => clauses.has(key))
  const linked = [...clauses.keys()].reduce<NodeKey | undefined>((most, key) =>
    (counts.get(key) ?? 0) > (most ? counts.get(most) ?? 0 : 0) ? key : most, undefined)
  const current = trail.at(-1) ?? linked ?? unresolved[0]?.from ?? clauses.keys().next().value
  const affected = useMemo(() => current ? affectedNodes(current, links) : [], [current, links])
  const visible = useMemo(() => {
    const term = query.trim().toLowerCase()
    if (!term) return listed
    return listed.map(contract => ({ ...contract, nodes: contract.nodes.filter(node =>
      node.title.toLowerCase().includes(term) || node.number.startsWith(term) || matchesClauseCode(node.code, term)) }))
      .filter(contract => contract.nodes.length)
  }, [listed, query])

  useEffect(() => {
    const scroller = list.current
    const selected = scroller?.querySelector('[aria-current="true"]')?.getBoundingClientRect()
    if (!scroller || !selected) return
    // The list scrolls by itself, so the page around it stays where it is.
    const { top, bottom } = scroller.getBoundingClientRect()
    if (selected.top < top) scroller.scrollTop -= top - selected.top
    else if (selected.bottom > bottom) scroller.scrollTop += selected.bottom - bottom
  }, [current, query, graph])
  useLayoutEffect(() => {
    // Only the map scrolls. Keep the underlying document's caret and scroll position intact.
    if (view.current) view.current.scrollTop = 0
    if (!own && heading.current === document.activeElement) heading.current?.scrollIntoView({ block: "nearest" })
  }, [current, own])
  useEffect(() => {
    if (!focusStart || graph) return
    const focused = document.activeElement
    if (focused?.closest(".link-modes") || !focused || focused === document.body || focused.closest("[inert]")) {
      list.current?.querySelector<HTMLButtonElement>('[aria-current="true"]')?.focus({ preventScroll: true })
    }
  }, [focusStart, graph])

  if (!current) return header?.(undefined) ?? null
  const selected = clauses.get(current)!
  // Links between contracts are the easiest to forget, so they come first.
  const outside = (key: NodeKey) => clauses.get(key)?.contract.id !== selected.contract.id
  const reliesOn = links.filter(link => link.from === current).sort((a, b) => Number(outside(b.to)) - Number(outside(a.to)))
  const direct = links.filter(link => link.to === current).sort((a, b) => Number(outside(b.from)) - Number(outside(a.from)))
  const further = affected.filter(({ via }) => via.length)
  const affectedOutside = affected.filter(({ id }) => outside(id)).length
  const matches = (link: ProjectMapLink) => !filter || hasKind(link, filter)
  const shownReliesOn = reliesOn.filter(matches)
  const hidden = reliesOn.length - shownReliesOn.length
  const shownDirect = direct.filter(matches)
  // Every clause to check stays in view, whatever the filter.
  const otherDirect = direct.filter(link => !matches(link))
  const impactOrder = new Map([...shownDirect, ...otherDirect].map(({ from }, i) => [from, i]))
  const indirect = further.map(({ id, via }, i) => {
    impactOrder.set(id, direct.length + i)
    return impactOrder.get(via[0])!
  })
  const broken = unresolved.filter(link => link.from === current)

  function place(key: NodeKey) {
    const { number, contract } = clauses.get(key)!
    return contract.id === own ? t("clause", { number }) : t("place", { contract: contract.title, number })
  }

  function visit(key: NodeKey) {
    setVisited(trail.length ? [...trail, key] : [selected.key, key])
    // The chosen card leaves the screen with the earlier clause.
    heading.current?.focus({ preventScroll: true })
  }

  function moveFocus(event: KeyboardEvent<HTMLElement>) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
    const buttons = [...event.currentTarget.querySelectorAll<HTMLButtonElement>("li > button")]
    const position = buttons.indexOf(event.target as HTMLButtonElement)
    const destination = { ArrowUp: position - 1, ArrowDown: position + 1, Home: 0, End: buttons.length - 1 }[event.key]
    if (position < 0 || destination === undefined) return
    event.preventDefault()
    buttons[Math.max(0, Math.min(destination, buttons.length - 1))]?.focus()
  }

  function card(key: NodeKey, link?: ProjectMapLink, via: NodeKey[] = []) {
    const types = link?.types.filter(type => type !== "cross-reference") ?? []
    return <li key={key}>
      <button type="button" className="link-card" data-semantic-link={link?.semantic?.id} data-outside={outside(key) || undefined} onClick={() => visit(key)}>
        <span className="link-place">{place(key)}</span>
        <strong>{clauses.get(key)!.title}</strong>
        {link?.quote && <Quote {...link.quote} />}
        {link?.semantic && <span className="link-place link-kind">{t("semantic")}</span>}
        {link?.semantic?.changed && <span className="link-warning">{t("semanticChanged")}</span>}
        {(types.length > 0 || link?.dependent) && <span className="link-place link-kind">
          {[...types.map(type => typeText(type)), ...link?.dependent ? [t("dependent")] : []].join(" · ")}</span>}
        {via.length > 0 && <span className="link-place">{impactText("via", { path: via.toReversed().map(step => clauses.get(step)!.title).join(" → ") })}</span>}
      </button>
    </li>
  }

  return <>{header?.(current)}<div className="link-presentation">
    <div className="link-modes">
      <Button size="sm" variant="ghost" aria-pressed={graph} onClick={() => setGraph(true)}>
        <Network aria-hidden="true" />{t("graph")}
      </Button>
      <Button size="sm" variant="ghost" aria-pressed={!graph} onClick={() => { setInitialTrial(undefined); setGraph(false) }}>
        <ListChecks aria-hidden="true" />{t("impact")}
      </Button>
      <span>{graph ? t(present.includes("semantic") ? "semanticHint" : "graphHint") : t("selectedHint")}</span>
    </div>
    {graph ? <ReferenceGraph map={map} selected={trail.at(-1)} select={key => setVisited([key])} note={note} open={open} initialTrial={initialTrial}
      discuss={discuss} own={own} refresh={refresh} /> : <div className="link-explorer">
    <div className="link-index">
      <div className="link-search">
        <Search size={15} aria-hidden="true" />
        <input ref={search} type="search" aria-label={t("find")} placeholder={t("searchHint")} value={query}
          onChange={event => { setQuery(event.target.value); if (list.current) list.current.scrollTop = 0 }}
          onKeyDown={event => {
            if (event.key === "Escape" && query) {
              event.preventDefault()
              event.stopPropagation()
              setQuery("")
            } else if (event.key === "ArrowDown" || event.key === "Enter") {
              event.preventDefault()
              list.current?.querySelector("button")?.focus()
            }
          }} />
        {query && <Button variant="ghost" size="icon-xs" aria-label={t("clearSearch")} onClick={() => {
          setQuery("")
          search.current?.focus()
        }}><X aria-hidden="true" /></Button>}
      </div>
      <nav ref={list} className="link-list" aria-label={t("clauses")} onKeyDown={moveFocus}>
        {!visible.length && <p role="status" className="link-map-empty">{t("noMatches")}</p>}
        {visible.map(contract => <section key={contract.id} aria-label={contract.title}>
          {contract.id !== own && <h3>{contract.title}{contract.project !== undefined && <span>{t("otherProject", { project: contract.project })}</span>}</h3>}
          <ol>{contract.nodes.map(node => {
            const count = counts.get(node.key) ?? 0
            return <li key={node.key}>
              <button type="button" title={node.title} aria-current={node.key === current ? "true" : undefined} data-linked={count > 0 || undefined}
                onClick={() => setVisited([node.key])}>
                <span className="link-number">{node.number}</span><span className="link-title">{node.title}</span>
                {unresolved.some(link => link.from === node.key) && <CircleAlert className="link-broken" size={15} role="img" aria-label={t("hasUnresolved")} />}
                {count > 0 && <span className="link-count" aria-label={t("linkCount", { count })}>{count}</span>}
              </button>
            </li>
          })}</ol>
        </section>)}
      </nav>
    </div>

    <div ref={view} className="link-view">
      {note}
      {links.length === 0 && <p className="link-map-empty">{t("noLinks")}</p>}
      {present.length > 1 && <div className="link-filter" role="group" aria-label={t("filter")}>
        <Button size="sm" variant="outline" aria-pressed={!filter} onClick={() => setChosen(undefined)}>{t("allTypes")}</Button>
        {present.map(type => <Button key={type} size="sm" variant="outline" aria-pressed={filter === type} onClick={() => setChosen(type)}>
          {type === "semantic" ? t("semantic") : typeText(type)} <span className="link-count">{[...reliesOn, ...direct].filter(link => hasKind(link, type)).length}</span>
        </Button>)}
      </div>}
      <LinkFlow left={shownReliesOn.length} right={direct.length} indirect={indirect}>
        <section className="link-selected" aria-label={t("selected")}>
          <header>
            <h3><Focus size={17} aria-hidden="true" />{t("selected")}</h3>
            <p>{t("selectedHint")}</p>
          </header>
          <div>
            <article>
              <span className="link-place">{place(current)} <span className="clause-code">{selected.code}</span></span>
              <h4 ref={heading} tabIndex={-1}>{selected.title}</h4>
              <p className="link-wording">{selected.text || t("noWording")}</p>
              {broken.map(({ target, wording }) => <p key={target} className="link-warning">
                <CircleAlert size={16} aria-hidden="true" />{wording ? t("brokenWording", { wording }) : t("broken")}</p>)}
              {open(current, selected.title)}
              {selected.contract.canTrial && selected.text && <Button type="button" size="sm" variant="outline"
                data-trial-open="" onClick={() => {
                  setVisited([current])
                  setInitialTrial(current)
                  setGraph(true)
                }}>
                <ScanText data-icon="inline-start" aria-hidden="true" />{trialText("open")}
              </Button>}
            </article>
            {trail.length > 1 && <Button size="sm" variant="ghost" onClick={() => {
              setVisited(trail.slice(0, -1))
              heading.current?.focus({ preventScroll: true })
            }}><ArrowLeft data-icon="inline-start" aria-hidden="true" /><span>{t("back", { title: clauses.get(trail.at(-2)!)!.title })}</span></Button>}
          </div>
        </section>
        <section className="link-relies" aria-label={t("reliesOn")}>
          <header>
            <h3><GitFork size={17} aria-hidden="true" />{t("reliesOn")}</h3>
            <p>{t("reliesOnHint")}</p>
          </header>
          <div>
            {shownReliesOn.length > 0 && <ul className="link-direct">{shownReliesOn.map(link => card(link.to, link))}</ul>}
            {!reliesOn.length && <p className="link-none">{t("reliesOnNone")}</p>}
            {hidden > 0 && <p className="link-hidden">{t("hiddenLinks", { count: hidden })}</p>}
          </div>
        </section>
        <section className="link-dependent" aria-label={t("affected")}>
          <header>
            <h3><ListChecks size={18} aria-hidden="true" />{t("affected")}</h3>
            <p>{t("affectedHint", { count: affected.length })}{affectedOutside > 0 && " " + t("affectedOutside", { count: affectedOutside })}</p>
          </header>
          <div>
            {shownDirect.length > 0 && <ul className="link-direct">{shownDirect.map(link => card(link.from, link))}</ul>}
            {!direct.length && <p className="link-none">{t("affectedNone")}</p>}
            {otherDirect.length > 0 && <><h4>{t("otherTypes")}</h4><ul className="link-direct">{otherDirect.map(link => card(link.from, link))}</ul></>}
            {further.length > 0 && <><h4>{t("further")}</h4><ul className="link-indirect">{further.map(({ id, via }) => card(id, undefined, via))}</ul></>}
          </div>
        </section>
      </LinkFlow>
    </div>
    </div>}
  </div></>
}
