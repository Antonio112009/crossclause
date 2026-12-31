// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react"
import { BaseEdge, getBezierPath, type EdgeProps, Background, Handle, MarkerType, Position, ReactFlow, type Edge, type Node, type NodeProps,
  type ReactFlowInstance, type XYPosition } from "@xyflow/react"
import { ArrowDownLeft, ArrowUpRight, ChevronsDownUp, ChevronsUpDown, CircleAlert, FileText, GripVertical,
  LocateFixed, Maximize, MessageSquare, Minus, Plus, RotateCcw, ScanText, Search, X } from "lucide-react"
import { useTranslations } from "next-intl"
import { removeSemanticLink } from "@/app/workspace/proposal-impact"
import { Button, buttonVariants } from "@/components/ui/button"
import { matchesClauseCode } from "@/lib/clause-code"
import { referenceChain, type NodeKey, type ProjectMap, type ProjectMapContract, type ProjectMapNode } from "@/lib/project-link-map"
import { referencePath } from "@/lib/reference-path"
import { referenceLayout } from "@/lib/reference-layout"
import type { TrialKind } from "@/lib/wording-trial"
import { useWordingTrial } from "./use-wording-trial"
import { WordingTrial, TrialTag } from "./wording-trial"
import "@xyflow/react/base.css"
import "./reference-graph.css"

type DocumentNode = Node<{
  contract: ProjectMapContract; expanded: boolean; count: number; broken: boolean; toggle?: (id: string) => void
}, "contract">
type ClauseNode = Node<{
  clause: ProjectMapNode; chosen: boolean; origin: boolean; linked: boolean; broken: boolean
  kind?: TrialKind | "root"; risk?: TrialKind; wording?: string
  inspect: (key: NodeKey) => void
}, "clause">
type Card = DocumentNode | ClauseNode
const fitOptions = { padding: 28, maxZoom: 1.12 }

function Ports() {
  return <>
    <Handle type="target" position={Position.Left} />
    <Handle type="source" position={Position.Right} />
  </>
}

// The layout fixes each card's size. Supply the two side midpoints on every
// controlled update so arrows never have to wait for a ResizeObserver event.
function portsFor({ width, height }: { width: number; height: number }): Node["handles"] {
  const diameter = 9 // .graph-canvas .react-flow__handle
  const side = { width: diameter, height: diameter, y: (height - diameter) / 2 }
  return [
    { ...side, type: "target", position: Position.Left, x: -diameter / 2 },
    { ...side, type: "source", position: Position.Right, x: width - diameter / 2 },
  ]
}

function DocumentCard({ data: { contract, expanded, toggle, count, broken } }: NodeProps<DocumentNode>) {
  const t = useTranslations("linkMap")
  return <div className="graph-document" data-expanded={expanded}>
    <div className="graph-grip" title={t("drag")}>
      <GripVertical size={17} aria-hidden="true" />
      <FileText size={18} aria-hidden="true" />
      <div>
        {contract.project && <small>{t("otherProject", { project: contract.project })}</small>}
        <strong title={contract.title}>{contract.title}</strong>
        <small>{t("clausesCount", { count: contract.nodes.length })} · {t("refsCount", { count })}</small>
      </div>
      {broken && <CircleAlert className="link-broken" role="img" aria-label={t("hasUnresolved")} size={16} />}
      {toggle && <Button className="nodrag" size="icon-sm" variant="outline" aria-expanded={expanded}
        aria-label={t(expanded ? "collapse" : "expand", { title: contract.title })} onClick={() => toggle(contract.id)}>
        {expanded ? <ChevronsDownUp /> : <ChevronsUpDown />}
      </Button>}
    </div>
    {!expanded && <Ports />}
  </div>
}

function ClauseCard({ data: { clause, chosen, origin, broken, linked, inspect, kind, wording, risk } }: NodeProps<ClauseNode>) {
  const t = useTranslations("linkMap")
  return <div className="graph-clause" data-chosen={chosen} data-linked={linked} data-trial-kind={kind} data-risk={risk}>
    <div className="graph-grip" title={t("drag")}>
      <GripVertical size={16} aria-hidden="true" />{t("clause", { number: clause.number })}
      {kind ? <TrialTag kind={risk ?? kind} /> : origin && <strong>{t("start")}</strong>}
      {broken && <CircleAlert className="link-broken" role="img" aria-label={t("hasUnresolved")} size={16} />}
    </div>
    <button type="button" className="nodrag nowheel" aria-pressed={chosen}
      aria-label={t("clause", { number: clause.number }) + " · " + clause.title} onClick={() => inspect(clause.key)}>
      <strong>{clause.title}</strong>
      <span>{wording ?? (clause.text || t("noWording"))}</span>
    </button>
    <Ports />
  </div>
}

type XYBox = XYPosition & { width: number; height: number }
type Obstacles = Parameters<typeof referencePath>[2]
type Citation = Edge<{ boxes: Obstacles; semantic: boolean }>

function CitationLine(props: EdgeProps<Citation>) {
  const { sourceX, sourceY, targetX, targetY, markerEnd, style, data, label } = props
  const [curve, x, y] = getBezierPath(props)
  const detour = useMemo(() => referencePath({ x: sourceX, y: sourceY }, { x: targetX, y: targetY }, data!.boxes),
    [sourceX, sourceY, targetX, targetY, data?.boxes])
  return <BaseEdge path={detour ?? curve} markerEnd={markerEnd} style={style}
    labelStyle={{ fill: "var(--foreground)", fontSize: 14, fontWeight: 650 }}
    labelBgStyle={{ fill: "var(--background)", stroke: "var(--border)" }} labelBgPadding={[6, 3]} labelBgBorderRadius={7}
    label={label} labelX={detour ? sourceX + 18 : x} labelY={detour ? sourceY : y} />
}

const edgeTypes = { citation: CitationLine }
const nodeTypes = { contract: DocumentCard, clause: ClauseCard }

function RemoveDependency({ id, editor, refresh }: {
  id: string; editor: NonNullable<ProjectMap["editor"]>; refresh: () => void
}) {
  const t = useTranslations("linkMap")
  const [state, setState] = useState<"idle" | "confirm" | "removing" | "failed">("idle")
  const busy = state === "removing"
  const safeButton = useRef<HTMLButtonElement>(null)
  const previous = useRef(state)
  useLayoutEffect(() => {
    if (previous.current !== state && !busy) safeButton.current?.focus()
    previous.current = state
  }, [state, busy])
  async function remove() {
    setState("removing")
    try {
      const result = await removeSemanticLink(editor.organisationId, editor.actorId, id)
      if (result.status !== "removed") setState("failed")
      else {
        // The link card can disappear on refresh. Keep focus in its group
        // unless the user moved elsewhere while the request was pending.
        const card = safeButton.current?.closest("[data-semantic-link]")
        if (card && (card.contains(document.activeElement) || document.activeElement === document.body)) {
          card.closest("section")?.querySelector("h4")?.focus()
        }
      }
      refresh()
    } catch {
      setState("failed")
    }
  }
  if (state === "idle") return <Button ref={safeButton} type="button" size="sm" variant="ghost" data-remove-semantic
    onClick={() => setState("confirm")}>{t("removeSemantic")}</Button>
  return <div onKeyDown={event => {
    if (event.key === "Escape" && !busy) {
      event.preventDefault()
      event.stopPropagation()
      setState("idle")
    }
  }}>
    <p role="status">{t("removeSemanticHint")}</p>
    {state === "failed" && <p role="alert">{t("removeSemanticFailure")}</p>}
    <div className="flex flex-wrap gap-1">
      <Button type="button" size="sm" variant="destructive" data-confirm-remove-semantic disabled={busy}
        onClick={remove}>{t(busy ? "removingSemantic" : "confirmRemoveSemantic")}</Button>
      <Button ref={safeButton} type="button" size="sm" variant="outline" data-cancel-remove-semantic disabled={busy}
        onClick={() => setState("idle")}>{t("cancelRemoveSemantic")}</Button>
    </div>
  </div>
}

export default function ReferenceGraph({ map, selected, select, open, discuss, own, note, refresh, initialTrial }: {
  map: ProjectMap; selected?: NodeKey; select: (key: NodeKey) => void; own?: string; note?: ReactNode
  open: (key: NodeKey, title: string) => ReactNode; discuss?: (key: NodeKey) => void
  refresh?: () => void
  initialTrial?: NodeKey
}) {
  const t = useTranslations("linkMap")
  const relationship = useTranslations("clauseLink.relationships")
  const all = useMemo(() => new Map(map.contracts.flatMap(contract =>
    contract.nodes.map(clause => [clause.key, { clause, contract }] as const))), [map])
  const trialText = useTranslations("wordingTrial")
  const { active: trial, start, close } = useWordingTrial(map, all, initialTrial)
  const [trialOffsets, moveTrial] = useState(new Map<string, XYPosition>())
  const startButton = useRef<HTMLButtonElement>(null)
  const [expanded, expand] = useState(() => new Set(selected && all.has(selected) ? [all.get(selected)!.contract.id] : []))
  const [showDetails, show] = useState(!!initialTrial)
  const [origin, setOrigin] = useState(selected)
  const [query, search] = useState("")
  const [suggest, setSuggest] = useState(false)
  const [layoutOffsets, moveLayout] = useState(new Map<string, XYPosition>())
  const [chainOffsets, moveChain] = useState(new Map<string, XYPosition>())
  const [flow, ready] = useState<ReactFlowInstance<Card, Edge>>()
  const [zoom, scale] = useState<number>()
  const canvas = useRef<HTMLDivElement>(null)
  const descriptions = useMemo(() => ({
    "node.a11yDescription.default": t("nodeHelp"),
    "edge.a11yDescription.default": t("edgeHelp"),
    "handle.ariaLabel": t("port"),
  }), [t])
  useEffect(() => {
    // React Flow renders its credit separately from the configurable graph descriptions.
    canvas.current?.querySelector(".react-flow__attribution a")?.setAttribute("aria-label", t("attribution"))
  }, [flow, t])
  const [target, reveal] = useState<NodeKey>()
  const input = useRef<HTMLInputElement>(null)
  const [root, focus] = useState<NodeKey>()
  const chain = root && all.has(root) ? root : undefined
  const move = trial ? moveTrial : chain ? moveChain : moveLayout
  const offsets = trial ? trialOffsets : chain ? chainOffsets : layoutOffsets
  const visible = useMemo(() => trial?.view ?? (chain ? referenceChain(map, chain) : map), [map, chain, trial?.view])
  const groups = useMemo(() => chain || trial?.view ? new Set(visible.contracts.map(contract => contract.id)) : expanded,
    [chain, expanded, visible, trial?.view])
  const boxes = useMemo(() => referenceLayout(visible, groups), [visible, groups])
  const current = selected && all.get(selected)
  const highlighted = trial && (!selected || !boxes.has(selected)) ? trial.root : selected
  const previewButton = current && current.contract.canTrial && current.clause.text && <Button type="button"
    size="sm" variant="outline" data-trial-open="" ref={startButton} onClick={() => {
      show(true)
      moveTrial(new Map())
      start(current.clause.key)
    }}>
    <ScanText data-icon="inline-start" aria-hidden="true" />{trialText("open")}
  </Button>
  function endTrial() {
    if (!trial) return
    select(trial.root)
    close()
    reveal(undefined)
    requestAnimationFrame(() => startButton.current?.focus({ preventScroll: true }))
  }
  const inspect = (key: NodeKey) => {
    select(key)
    show(true)
    if (!origin || !all.has(origin)) setOrigin(key)
  }
  function go(key: NodeKey) {
    const id = all.get(key)!.contract.id
    if (chain && !boxes.has(key)) focus(undefined)
    if (!expanded.has(id)) expand(new Set(expanded).add(id))
    inspect(key)
    reveal(key)
    setSuggest(false)
  }
  const toggle = useCallback((id: string) => {
    focus(undefined)
    expand(previous => {
      const next = new Set(previous)
      if (!next.delete(id)) next.add(id)
      return next
    })
  }, [])

  // Only a search, a deliberate jump or a layout command changes the viewport.
  const lastLayout = useRef<Set<string>>(null)
  const previewOpen = useRef(false)
  useEffect(() => {
    if (!flow) return
    if (target) {
      const frame = requestAnimationFrame(() => {
        void flow.fitView({ nodes: [{ id: target }], ...fitOptions })
        reveal(undefined)
      })
      lastLayout.current = groups
      return () => cancelAnimationFrame(frame)
    }
    if (lastLayout.current === groups) return
    // Only switching panels needs an extra frame for the canvas resize.
    // Ordinary expand and collapse must finish before the next drag.
    const resizing = previewOpen.current !== !!trial
    const fit = () => {
      lastLayout.current = groups
      previewOpen.current = !!trial
      const initial = !trial && origin && groups.has(all.get(origin)?.contract.id ?? "") && window.innerWidth < 720
      void flow.fitView(initial ? { ...fitOptions, nodes: [{ id: origin! }] } : fitOptions)
        .then(() => scale(flow.getZoom()))
    }
    let frame = requestAnimationFrame(resizing ? () => { frame = requestAnimationFrame(fit) } : fit)
    return () => cancelAnimationFrame(frame)
  }, [flow, groups, target])

  const term = query.trim().toLowerCase()
  const found = term ? [...all.values()].filter(({ clause }) =>
    clause.title.toLowerCase().includes(term) || clause.number.startsWith(term) ||
    matchesClauseCode(clause.code, term) || clause.text.toLowerCase().includes(term)) : []
  const broken = new Set(map.unresolved.map(link => link.from))
  const related = new Set<NodeKey>()
  const counts = new Map<string, number>()
  const obstacles = useMemo(() => {
    const result: XYBox[] = []
    for (const contract of visible.contracts) {
      const parent = position(contract.id)
      const open = groups.has(contract.id)
      result.push({ ...parent.position, width: parent.width, height: open ? 69 : parent.height })
      if (!open) continue
      for (const { key } of contract.nodes) {
        const item = position(key)
        result.push({ x: parent.position.x + item.position.x, y: parent.position.y + item.position.y,
          width: item.width, height: item.height })
      }
    }
    return result
  }, [visible, groups, boxes, offsets])
  const edges = new Map<string, Citation>()
  for (const { from, to, semantic } of visible.links) {
    const left = all.get(from)?.contract.id, right = all.get(to)?.contract.id
    if (!left || !right) continue
    counts.set(left, (counts.get(left) ?? 0) + 1)
    if (from === highlighted) related.add(to)
    if (to === highlighted) related.add(from)
    const source = groups.has(left) ? from : left
    const target = groups.has(right) ? to : right
    if (source === target) continue
    const id = source + ">" + target
    const previous = edges.get(id)
    const hasSemantic = !!semantic || !!previous?.data?.semantic
    const active = from === highlighted || to === highlighted || previous?.className === "graph-active"
    const color = active ? "#1663da" : left === right ? "#6991c4" : "#8260ba"
    const count = previous ? Number(previous.label ?? 1) + 1 : 1
    const name = (key: NodeKey, expanded: boolean) => {
      const { contract, clause } = all.get(key)!
      return expanded ? contract.title + " · " + clause.number + " " + clause.title : contract.title
    }
    edges.set(id, {
      ariaLabel: name(from, source === from) + " → " + name(to, target === to) + " · " + t("refsCount", { count }) +
        (hasSemantic ? " · " + t("semantic") : ""),
      id, source, target, type: "citation", data: { boxes: obstacles, semantic: hasSemantic }, label: count > 1 ? String(count) : undefined,
      className: active ? "graph-active" : "",
      style: { strokeWidth: active ? 3 : 2, stroke: color, strokeDasharray: hasSemantic ? "6 5" : undefined }, zIndex: active ? 3 : 1,
      markerEnd: { type: MarkerType.ArrowClosed, color, width: 14, height: 14 },
    })
  }
  const nodes: Card[] = []
  function position(id: string) {
    const { x, y, width, height } = boxes.get(id)!
    const delta = offsets.get(id)
    return { id, position: { x: x + (delta?.x ?? 0), y: y + (delta?.y ?? 0) }, width, height, dragHandle: ".graph-grip" }
  }
  for (const contract of visible.contracts) {
    const { id } = contract
    const parent = position(id)
    nodes.push({ ...parent, type: "contract", handles: groups.has(id) ? undefined : portsFor(parent), data: {
      contract, expanded: groups.has(id), toggle: trial ? undefined : toggle, count: counts.get(id) ?? 0,
      broken: contract.nodes.some(node => broken.has(node.key)),
    } })
    if (!groups.has(id)) continue
    for (const clause of contract.nodes) {
      const { key } = clause
      const item = position(key)
      nodes.push({ ...item, type: "clause", parentId: id, handles: portsFor(item),
        extent: [[8, 78], [parent.width - 8, parent.height - 8]], zIndex: 4,
        data: { clause, chosen: key === highlighted, origin: !trial && key === origin, linked: related.has(key),
          kind: trial?.root === key ? "root" : trial?.marks.get(key),
          risk: trial?.marks.get(key),
          wording: trial?.root === key && trial.changed ? trial.wording : undefined,
          broken: broken.has(key), inspect } })
    }
  }

  function neighbours(outgoing: boolean) {
    const matches = map.links.filter(link => (outgoing ? link.from : link.to) === selected)
    return <section>
      <h4 tabIndex={-1}>{outgoing ? <ArrowUpRight size={16} /> : <ArrowDownLeft size={16} />}{t(outgoing ? "out" : "in")} · {matches.length}</h4>
      {!matches.length && <p>{t(outgoing ? "reliesOnNone" : "affectedNone")}</p>}
      {matches.map(link => {
        const key = outgoing ? link.to : link.from
        const neighbour = all.get(key)
        if (!neighbour) return null
        const { contract, clause } = neighbour
        const kinds = link.types.map(type => relationship(type))
        if (link.semantic) kinds.push(t("semantic"))
        return <div key={key} data-semantic-link={link.semantic?.id}>
          <button type="button" onClick={() => go(key)}>
            <small>{contract.title} · {t("clause", { number: clause.number })}</small>
            <strong>{clause.title}</strong>
            <small>{kinds.join(" · ")}</small>
            {link.semantic?.changed && <span className="link-warning">{t("semanticChanged")}</span>}
          </button>
          {link.semantic?.canRemove && map.editor && refresh &&
            <RemoveDependency key={link.semantic.id} id={link.semantic.id} editor={map.editor} refresh={refresh} />}
        </div>
      })}
    </section>
  }

  const full = map.contracts.every(item => expanded.has(item.id))
  return <div className="reference-graph" onKeyDown={event => {
    if (event.key !== "Escape") return
    event.stopPropagation()
    if (trial?.comparing) trial.pick(trial.index)
    else if (trial) endTrial()
    else if (suggest && term) { search(""); setSuggest(false) }
    else show(false)
  }}>
    {trial ? <div className="graph-tools trial-tools">
      <ScanText size={17} aria-hidden="true" />
      <strong>{trialText(trial.comparing ? "options.title" : "title")}</strong>
      <span>{trialText("private")}</span>
      <Button type="button" size="sm" variant="outline" onClick={() => trial.comparing ? trial.pick(trial.index) : endTrial()}>
        {trialText(trial.comparing ? "options.back" : "return")}
      </Button>
    </div> : <div className="graph-tools">
      <div className="graph-lookup" onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setSuggest(false)
      }}>
        <Search size={16} aria-hidden="true" />
        <input ref={input} type="search" placeholder={t("searchText")} aria-label={t("searchText")} value={query}
          onChange={event => { search(event.target.value); setSuggest(true) }} onFocus={() => setSuggest(true)}
          onKeyDown={event => {
            if (event.key === "Enter" && found[0]) {
              setOrigin(found[0].clause.key)
              go(found[0].clause.key)
            }
          }} />
        {query && <Button size="icon-xs" variant="ghost" aria-label={t("clearSearch")} onClick={() => {
          search(""); input.current?.focus()
        }}><X /></Button>}
        {term && suggest && <div className="graph-results">
          {!found.length && <p role="status">{t("noMatches")}</p>}
          {found.map(({ contract, clause }) => <button type="button" key={clause.key} onClick={() => {
            setOrigin(clause.key)
            go(clause.key)
          }}>
            <small>{contract.title} · {clause.number}</small><strong>{clause.title}</strong>
          </button>)}
        </div>}
      </div>
      {chain ? <Button size="sm" variant="outline" onClick={() => focus(undefined)}>
        <X />{t("showAll")}
      </Button> : <Button size="sm" variant="outline" onClick={() => expand(new Set(full ? [] : map.contracts.map(c => c.id)))}>
        {full ? <ChevronsDownUp /> : <ChevronsUpDown />}{t(full ? "collapseAll" : "expandAll")}
      </Button>}
      {!chain && current && map.links.some(link => link.from === selected) && <Button size="sm" variant="outline" onClick={() => {
        moveChain(new Map())
        focus(selected)
        setOrigin(selected)
      }}><LocateFixed />{t("showChain")}</Button>}
      {!showDetails && previewButton}
      {origin && origin !== selected && all.has(origin) && <Button size="sm" variant="ghost" onClick={() => go(origin)}>
        <LocateFixed />{t("start")} · {all.get(origin)!.clause.number}
      </Button>}
    </div>}
    {note}
    <div className="graph-body" data-trial-active={!!trial}>
      <div className="graph-canvas" ref={canvas} inert={!!trial?.comparing}>
        <ReactFlow<Card, Edge> nodes={nodes} edges={[...edges.values()]} nodeTypes={nodeTypes} edgeTypes={edgeTypes} onInit={ready}
          onNodesChange={changes => {
            const positions = changes.getByType("position")
            if (!positions.length) return
            move(previous => {
              const next = new Map(previous)
              for (const { id, position } of positions) {
                const initial = boxes.get(id)
                if (initial && position) next.set(id, { x: position.x - initial.x, y: position.y - initial.y })
              }
              return next
            })
          }}
          onMoveEnd={(_, view) => scale(view.zoom)}
          nodesConnectable={false} edgesReconnectable={false} elementsSelectable={false}
          deleteKeyCode={null} minZoom={0.08} maxZoom={2} fitView fitViewOptions={fitOptions}
          ariaLabelConfig={descriptions} aria-label={t("graph")} zoomOnDoubleClick={false}>
          <Background gap={20} color="color-mix(in srgb, var(--primary) 25%, transparent)" />
        </ReactFlow>
        <div className="graph-zoom">
          <Button size="icon-sm" variant="ghost" title={t("zoomOut")} aria-label={t("zoomOut")} onClick={() => flow?.zoomOut()}><Minus /></Button>
          <span>{zoom === undefined ? "…" : Math.round(zoom * 100) + "%"}</span>
          <Button size="icon-sm" variant="ghost" title={t("zoomIn")} aria-label={t("zoomIn")} onClick={() => flow?.zoomIn()}><Plus /></Button>
          <Button size="icon-sm" variant="ghost" title={t("fit")} aria-label={t("fit")} onClick={() => flow?.fitView(fitOptions)}><Maximize /></Button>
          <Button size="icon-sm" variant="ghost" title={t("reset")} aria-label={t("reset")} onClick={() => {
            move(new Map())
            requestAnimationFrame(() => void flow?.fitView(fitOptions))
          }}><RotateCcw /></Button>
        </div>
      </div>
      {trial ? <WordingTrial trial={trial} selected={highlighted} close={endTrial}
        locate={key => { select(key); reveal(key) }} /> : current && showDetails && <section className="graph-details" key={current.clause.key} aria-label={t("details")}>
        <header>
          <span>{current.contract.title} · {t("clause", { number: current.clause.number })}</span>
          <Button size="icon-sm" variant="ghost" aria-label={t("closeDetails")} onClick={() => show(false)}><X /></Button>
        </header>
        <h3>{current.clause.title}</h3>
        <p className="link-wording">{current.clause.text || t("noWording")}</p>
        {map.unresolved.filter(link => link.from === selected).map(({ target, wording }) =>
          <p key={target} className="link-warning">{wording ? t("brokenWording", { wording }) : t("broken")}</p>)}
        <div className="graph-actions">
          {previewButton}
          {open(current.clause.key, current.clause.title)}
          {discuss && current.contract.id === own && <Button size="sm" onClick={() => discuss(current.clause.key)}>
            <MessageSquare />{t("discuss")}
          </Button>}
          {current.contract.canDiscuss && current.contract.id !== own &&
            <a className={buttonVariants({ size: "sm" })} href={current.clause.href + "#chat"} target="_blank" rel="noreferrer">
              <MessageSquare size={15} />{t("discuss")}
            </a>}
        </div>
        {neighbours(true)}
        {neighbours(false)}
      </section>}
    </div>
  </div>
}
