// SPDX-License-Identifier: AGPL-3.0-only
import { clauseCodes } from "./clause-code.ts"
import { clauseOutline } from "./clause-hierarchy.ts"
import { storedReferences } from "./contract-references.ts"
import { excerpt, targetTitle, type ClauseId, type OrderedDraft, type ReferenceRelationship } from "./contract.ts"
import { linkExcerpt, linkMap, linkTypes, referenceExcerpt, type LinkQuote } from "./link-map.ts"

/** Copies and starter drafts share clause identifiers, so a clause on this map is always named together with its contract. */
export type NodeKey = `${string}:${ClauseId}`
export type ProjectMapNode = { key: NodeKey; number: string; title: string; depth: number; code: string; text: string; href: string }
export type ProjectMapContract = { canDiscuss?: true; canTrial?: true; revision?: number; id: string; title: string; href: string; project?: string; nodes: ProjectMapNode[] }
export type ProjectMapLink = { from: NodeKey; to: NodeKey; types: ReferenceRelationship[]; quote?: LinkQuote; dependent?: true
  semantic?: { id: string; changed: boolean; canRemove?: boolean }
  /** Stored references behind a link between contracts. */
  references?: string[] }
export type ProjectMapUnresolved = { from: NodeKey; target: string; wording?: string }
export type ProjectMap = { contracts: ProjectMapContract[]; links: ProjectMapLink[]; unresolved: ProjectMapUnresolved[]
  projectId?: string; trialStamp?: string; workingChanges?: true; editor?: { organisationId: string; actorId: string } }

export type MapSource = { id: string; title: string; href: string; project?: string; draft: OrderedDraft }
export type ContractLinkRow = { id: string; source: string; target: string; clause: ClauseId; relationship: ReferenceRelationship }
export type SemanticLinkRow = { id: string; source: string; target: string; from: ClauseId; clause: ClauseId
  changed: boolean; canRemove?: boolean }

export function nodeKey(contract: string, clause: ClauseId): NodeKey {
  return `${contract}:${clause}`
}

/** The rows must join both contracts under the viewer's access. A row counts while the source's saved text still uses it. */
export function projectLinkMap(sources: readonly MapSource[], rows: readonly ContractLinkRow[],
  semantic: readonly SemanticLinkRow[] = []): ProjectMap {
  const drafts = new Map(sources.map(source => [source.id, source.draft]))
  const links = new Map<string, ProjectMapLink>()
  const unresolved: ProjectMapUnresolved[] = []
  const connected = new Set<string>()

  for (const { id, draft, project } of sources) {
    const outline = clauseOutline(draft)
    const own = linkMap(draft)
    for (const { from, to, types, dependent } of own.links) {
      const link = { from: nodeKey(id, from), to: nodeKey(id, to), types, quote: linkExcerpt(draft.clauses[from], to, outline, from),
        ...(dependent && { dependent }) }
      links.set(`${link.from} ${link.to}`, link)
    }
    // Another project looks after broken links inside its own contracts.
    for (const { from, target, wording } of project === undefined ? own.unresolved : []) {
      unresolved.push({ from: nodeKey(id, from), target, ...(wording && { wording }) })
    }

    const leaving = new Map(rows.filter(row => row.source === id).map(row => [row.id, row]))
    if (!leaving.size) continue
    const known = new Set(leaving.keys())
    for (const clause of draft.order) {
      for (const [reference, wording] of storedReferences(draft.clauses[clause], known)) {
        const { target, clause: destination, relationship } = leaving.get(reference)!
        const targetDraft = drafts.get(target)
        if (!targetDraft) continue
        connected.add(id)
        const from = nodeKey(id, clause)
        const to = nodeKey(target, destination)
        if (!targetDraft.clauses[destination]) {
          unresolved.push({ from, target: to, wording })
          continue
        }
        connected.add(target)
        const recorded = links.get(`${from} ${to}`)
        const types = new Set([...recorded?.types ?? [], relationship])
        links.set(`${from} ${to}`, { from, to, types: linkTypes.filter(type => types.has(type)),
          references: [...recorded?.references ?? [], reference],
          quote: recorded?.quote ?? referenceExcerpt(draft.clauses[clause], reference, outline) })
      }
    }
  }

  // Keep the confirmation independent of any written reference joining the
  // same two clauses. Either may later disappear without deleting the other.
  for (const { source, target, from: dependent, clause, id, changed, canRemove } of semantic) {
    if (!drafts.get(source)?.clauses[dependent] || !drafts.get(target)?.clauses[clause]) continue
    const from = nodeKey(source, dependent)
    const to = nodeKey(target, clause)
    if (from === to) continue
    connected.add(source)
    connected.add(target)
    const key = `${from} ${to}`
    const edge = links.get(key) ?? { from, to, types: [] }
    links.set(key, { ...edge, semantic: { id, changed, ...(canRemove && { canRemove }) } })
  }

  // Another project's contract belongs here only through a working connection with this one.
  const shown = sources.filter(source => source.project === undefined || connected.has(source.id))
  const visible = new Set(shown.flatMap(({ id, draft }) => draft.order.map(clause => nodeKey(id, clause))))
  return {
    contracts: shown.map(({ id, title, href, project, draft }) => {
      const outline = clauseOutline(draft)
      const codes = clauseCodes(draft.order)
      return { id, title, href, ...(project !== undefined && { project }), nodes: [...outline.values()].map(({ id: clause, number, depth }) => {
        const text = excerpt(draft.clauses[clause], outline).trim()
        return { key: nodeKey(id, clause), number: String(number), title: targetTitle(clause, draft.clauses), depth,
          code: codes.get(clause)!, text,
          href: `${href}?${new URLSearchParams({ clause })}` }
      }) }
    }),
    links: [...links.values()].filter(link => visible.has(link.from)),
    unresolved: unresolved.filter(link => visible.has(link.from)),
  }
}

/** Puts the working draft in place of its saved copy. Links to other contracts stay while the draft still uses them. */
export function withWorkingDraft(map: ProjectMap, own: MapSource): ProjectMap {
  const live = projectLinkMap([{ ...own, project: undefined }], [])
  const body = (key: NodeKey) => key.startsWith(own.id + ":") ? own.draft.clauses[key.slice(own.id.length + 1) as ClauseId] : undefined
  const mine = (key: string) => key.startsWith(own.id + ":")
  const source = map.contracts.find(c => c.id === own.id)
  const saved = new Map(source?.nodes.map(node => [node.key, node]))
  const changed = new Set(live.contracts[0].nodes.filter(node => {
    const original = saved.get(node.key)
    return original?.text !== node.text || original.title !== node.title
  }).map(node => node.key))
  const links = new Map(live.links.map(link => [link.from + " " + link.to, link]))
  for (const link of map.links) {
    const { from, to, references = [], semantic } = link
    if ((mine(from) && !body(from)) || (mine(to) && !body(to))) continue
    const key = from + " " + to
    if (!mine(from) || (!mine(to) && references.length && storedReferences(body(from)!, new Set(references)).size)) links.set(key, link)
    if (semantic) {
      const edge = links.get(key) ?? { from, to, types: [] }
      links.set(key, { ...edge, semantic: { ...semantic, changed: semantic.changed || changed.has(from) || changed.has(to) } })
    }
  }
  if (source?.canTrial) {
    live.contracts[0].canTrial = true
    live.contracts[0].revision = source.revision
  }
  // A dependency mark can change without changing a single visible word.
  const dirty = source && (changed.size > 0 || source.nodes.length !== live.contracts[0].nodes.length ||
    source.nodes.some((node, i) => node.key !== live.contracts[0].nodes[i]?.key || node.number !== live.contracts[0].nodes[i]?.number) ||
    links.size !== map.links.length || map.links.some(edge => {
      if (!mine(edge.from)) return false
      const current = links.get(edge.from + " " + edge.to)
      return !current || current.dependent !== edge.dependent || current.types.join() !== edge.types.join()
    }))
  return {
    ...map,
    ...(dirty && { workingChanges: true as const }),
    contracts: [...live.contracts, ...map.contracts.filter(contract => contract.id !== own.id)],
    links: [...links.values()],
    unresolved: [...live.unresolved, ...map.unresolved.filter(({ from, target }) => !mine(from) || (target.includes(":") && body(from)))],
  }
}

export function affectedNodes(start: NodeKey, links: readonly Pick<ProjectMapLink, "from" | "to">[]) {
  const incoming = Map.groupBy(links, link => link.to)
  const paths = new Map<NodeKey, NodeKey[]>([[start, []]])
  const affected: { id: NodeKey; via: NodeKey[] }[] = []
  // A Map keeps visiting entries added during the walk, which makes this breadth-first.
  for (const [current, path] of paths) {
    for (const { from } of incoming.get(current) ?? []) {
      if (paths.has(from)) continue
      const via = current === start ? [] : [current, ...path]
      paths.set(from, via)
      affected.push({ id: from, via })
    }
  }
  return affected
}

/** Follow citations, not the reverse impact direction. Never infer an edge from matching clause numbers. */
export function referenceChain(map: ProjectMap, start: NodeKey): ProjectMap {
  const outgoing = Map.groupBy(map.links, link => link.from)
  const keys = new Set([start])
  for (const key of keys) for (const { to } of outgoing.get(key) ?? []) keys.add(to)
  return {
    contracts: map.contracts.map(contract => ({ ...contract, nodes: contract.nodes.filter(node => keys.has(node.key)) }))
      .filter(contract => contract.nodes.length),
    links: map.links.filter(link => keys.has(link.from)),
    unresolved: map.unresolved.filter(link => keys.has(link.from)),
  }
}
