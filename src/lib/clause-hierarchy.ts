// SPDX-License-Identifier: AGPL-3.0-only
import type { ClauseId, Draft, OrderedDraft } from "./contract.ts"

export type ClauseNumber = number | string
export type ClausePlacement = {
  id: ClauseId
  number: ClauseNumber
  parent: ClauseId | null
  depth: number
  start: number
  end: number
  previous?: ClauseId
  next?: ClauseId
}
export type ClauseOutline = ReadonlyMap<ClauseId, ClausePlacement>
export type ClauseNumbering = ReadonlyMap<ClauseId, Pick<ClausePlacement, "number">> | readonly ClauseId[]

export function clauseNumber(id: ClauseId, numbering: ClauseNumbering): ClauseNumber | undefined {
  if ("get" in numbering) return numbering.get(id)?.number
  const position = numbering.indexOf(id)
  return position < 0 ? undefined : position + 1
}

export function buildClauseOutline(order: readonly ClauseId[], parentOf: (id: ClauseId, index: number) => unknown): ClauseOutline | undefined {
  const outline = new Map<ClauseId, ClausePlacement>()
  const stack: ClausePlacement[] = []
  const siblings = new Map<ClauseId | null, { last: ClausePlacement; count: number }>()
  for (const [index, id] of order.entries()) {
    const rawParent = parentOf(id, index)
    if (outline.has(id) || (rawParent != null && typeof rawParent !== "string")) return
    const parentIndex = rawParent == null ? -1 : stack.findIndex(entry => entry.id === rawParent)
    if (rawParent != null && parentIndex < 0) return
    while (stack.length > parentIndex + 1) stack.pop()!.end = index
    const ancestor = stack.at(-1)
    const parent = ancestor?.id ?? null
    const sibling = siblings.get(parent)
    const count = (sibling?.count ?? 0) + 1
    const placement: ClausePlacement = {
      id, parent, depth: stack.length, start: index, end: order.length,
      number: ancestor ? `${ancestor.number}.${count}` : count,
      previous: sibling?.last.id,
    }
    if (sibling) sibling.last.next = id
    siblings.set(parent, { last: placement, count })
    outline.set(id, placement)
    stack.push(placement)
  }
  return outline
}

export function draftClauseOutline(draft: OrderedDraft) {
  return buildClauseOutline(draft.order, id => draft.clauses[id]?.attrs?.parent)
}

export function clauseOutline(draft: OrderedDraft) {
  const outline = draftClauseOutline(draft)
  if (!outline) throw Error("Invalid clause hierarchy")
  return outline
}

export function clauseWithParent(body: Draft[ClauseId], parent: ClauseId | null) {
  const { parent: _old, ...attrs } = body.attrs ?? {}
  const { attrs: _attrs, ...content } = body
  const next = parent ? { ...attrs, parent } : attrs
  return Object.keys(next).length ? { ...content, attrs: next } : content
}

export function moveClauseBranch(draft: OrderedDraft, id: ClauseId, direction: -1 | 1): OrderedDraft | undefined {
  const outline = clauseOutline(draft)
  const branch = outline.get(id)
  const neighbourId = direction < 0 ? branch?.previous : branch?.next
  const neighbour = neighbourId && outline.get(neighbourId)
  if (!branch || !neighbour) return
  const [first, second] = direction < 0 ? [neighbour, branch] : [branch, neighbour]
  return { ...draft, order: [...draft.order.slice(0, first.start), ...draft.order.slice(second.start, second.end),
    ...draft.order.slice(first.start, first.end), ...draft.order.slice(second.end)] }
}

export function changeClauseDepth(draft: OrderedDraft, id: ClauseId, direction: -1 | 1): OrderedDraft | undefined {
  const outline = clauseOutline(draft)
  const entry = outline.get(id)
  if (!entry) return
  if (direction > 0) {
    if (!entry.previous) return
    return { ...draft, clauses: { ...draft.clauses, [id]: clauseWithParent(draft.clauses[id], entry.previous) } }
  }
  const parent = entry.parent && outline.get(entry.parent)
  if (!parent) return
  const order = [...draft.order.slice(0, entry.start), ...draft.order.slice(entry.end, parent.end),
    ...draft.order.slice(entry.start, entry.end), ...draft.order.slice(parent.end)]
  return { order, clauses: { ...draft.clauses, [id]: clauseWithParent(draft.clauses[id], parent.parent) } }
}

export function orderClauseBranches(order: readonly ClauseId[], clauses: Draft): ClauseId[] | undefined {
  const ids = new Set(order)
  if (ids.size !== order.length) return
  const children = new Map<ClauseId | null, ClauseId[]>()
  for (const id of order) {
    const parent = clauses[id]?.attrs?.parent ?? null
    if (parent !== null && !ids.has(parent)) return
    const siblings = children.get(parent) ?? []
    siblings.push(id)
    children.set(parent, siblings)
  }
  const result: ClauseId[] = []
  const pending = [...(children.get(null) ?? [])].reverse()
  while (pending.length) {
    const id = pending.pop()!
    result.push(id)
    const nested = children.get(id) ?? []
    for (let index = nested.length - 1; index >= 0; index--) pending.push(nested[index])
  }
  return result.length === order.length ? result : undefined
}

// A chosen structure replaces only branches that the merged parent links cannot describe.
export function applyChosenClauseParents(order: readonly ClauseId[], clauses: Draft, chosen: OrderedDraft) {
  const valid = new Set<ClauseId>()
  const invalid = new Set<ClauseId>()
  for (const id of order) {
    const path = new Set<ClauseId>()
    let ancestor: ClauseId | null = id
    while (ancestor !== null && clauses[ancestor] && !valid.has(ancestor) && !invalid.has(ancestor) && !path.has(ancestor)) {
      path.add(ancestor)
      ancestor = clauses[ancestor].attrs?.parent ?? null
    }
    const result = ancestor === null || valid.has(ancestor) ? valid : invalid
    for (const member of path) result.add(member)
  }
  for (const id of invalid) {
    let parent: ClauseId | null = chosen.clauses[id]?.attrs?.parent ?? null
    while (parent !== null && !clauses[parent]) parent = chosen.clauses[parent]?.attrs?.parent ?? null
    clauses[id] = clauseWithParent(clauses[id], parent)
  }
}
