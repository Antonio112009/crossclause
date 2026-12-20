// SPDX-License-Identifier: AGPL-3.0-only
import { clauseOutline, clauseWithParent } from "./clause-hierarchy.ts"
import {
  contractParagraphs, excerpt, isTarget, referenceText,
  type ClauseId, type OrderedDraft, type Target,
} from "./contract.ts"

export function placeClauseBranch(
  draft: OrderedDraft, id: ClauseId, anchor: ClauseId, side: "before" | "after",
): OrderedDraft | undefined {
  const outline = clauseOutline(draft)
  const source = outline.get(id)
  const destination = outline.get(anchor)
  if (!source || !destination || (destination.start >= source.start && destination.start < source.end)) return
  const boundary = side === "before" ? destination.start : destination.end
  if (source.parent === destination.parent && (boundary === source.start || boundary === source.end)) return
  const order = draft.order.slice()
  const branch = order.splice(source.start, source.end - source.start)
  order.splice(boundary >= source.end ? boundary - branch.length : boundary, 0, ...branch)
  const clauses = source.parent === destination.parent ? draft.clauses
    : { ...draft.clauses, [id]: clauseWithParent(draft.clauses[id], destination.parent) }
  return { order, clauses }
}

type ChangedReference = {
  source: ClauseId
  target: Target
  paragraph: number
  inline: number
  before: string
  after: string
  passage: string
}

// A destination may occur several times with different wording in the same paragraph.
export function changedMoveReferences(current: OrderedDraft, proposed: OrderedDraft) {
  const before = clauseOutline(current)
  const after = clauseOutline(proposed)
  const changes: ChangedReference[] = []
  for (const source of proposed.order) {
    contractParagraphs(current.clauses[source]).forEach((block, paragraph) => {
      let passage: string | undefined
      block.content?.forEach((node, inline) => {
        if (node.type !== "reference" || !isTarget(node.attrs?.target)) return
        const { target, wording } = node.attrs
        const oldLabel = referenceText(target, before, wording)
        const newLabel = referenceText(target, after, wording)
        if (oldLabel === newLabel) return
        passage ??= excerpt(block, before)
        changes.push({ source, target, paragraph, inline, before: oldLabel, after: newLabel, passage })
      })
    })
  }
  return changes
}
