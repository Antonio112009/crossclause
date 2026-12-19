// SPDX-License-Identifier: AGPL-3.0-only
import { readClauseOrigins, type ClauseId, type OrderedDraft } from "./contract.ts"

type ClauseMerge = { survivor: ClauseId; source: ClauseId }

function mergesAgainst(base: OrderedDraft, draft: OrderedDraft): ClauseMerge[] {
  const present = new Set(draft.order)
  return draft.order.flatMap(survivor => readClauseOrigins(draft.clauses[survivor].attrs?.origins)
    .filter(origin => origin.operation === "merge" && base.clauses[origin.source] && !present.has(origin.source))
    .map(origin => ({ survivor, source: origin.source })))
}

function changedPosition(base: OrderedDraft, draft: OrderedDraft, source: ClauseId) {
  const before = base.order.filter(id => id in draft.clauses)
  const after = draft.order.filter(id => id in base.clauses)
  const previous = new Set(before.slice(0, before.indexOf(source)))
  const current = after.slice(0, after.indexOf(source))
  return previous.size !== current.length || current.some(id => !previous.has(id))
}

export function conflictingClauseMerges(base: OrderedDraft, mine: OrderedDraft, saved: OrderedDraft,
  conflicts: ReadonlySet<ClauseId>): Map<ClauseId, ClauseId[]> {
  const local = mergesAgainst(base, mine)
  const remote = mergesAgainst(base, saved)
  const neighbours = new Map<ClauseId, Set<ClauseId>>()
  const competing = new Set<ClauseId>()
  function connect(clause: ClauseId, related: ClauseId) {
    const adjacent = neighbours.get(clause) ?? new Set<ClauseId>()
    adjacent.add(related)
    neighbours.set(clause, adjacent)
  }
  function collect(merges: ClauseMerge[], otherMerges: ClauseMerge[], other: OrderedDraft) {
    for (const { survivor, source } of merges) {
      connect(survivor, source)
      connect(source, survivor)
      const sameMerge = otherMerges.some(edge => edge.survivor === survivor && edge.source === source)
      if (!sameMerge && (!other.clauses[source] || changedPosition(base, other, source))) competing.add(source)
    }
  }
  collect(local, remote, saved)
  collect(remote, local, mine)

  const groups = new Map<ClauseId, ClauseId[]>()
  const visited = new Set<ClauseId>()
  for (const id of neighbours.keys()) {
    if (visited.has(id)) continue
    const connected = new Set([id])
    for (const member of connected) {
      visited.add(member)
      for (const next of neighbours.get(member) ?? []) connected.add(next)
    }
    const localEdges = local.filter(edge => connected.has(edge.survivor))
    const remoteEdges = remote.filter(edge => connected.has(edge.survivor))
    const differentMerges = localEdges.length > 0 && remoteEdges.length > 0 && (localEdges.length !== remoteEdges.length ||
      localEdges.some(edge => !remoteEdges.some(other => other.survivor === edge.survivor && other.source === edge.source)))
    if (!differentMerges && ![...connected].some(member => conflicts.has(member) || competing.has(member))) continue
    const members = [...new Set([...base.order, ...mine.order, ...saved.order])].filter(member => connected.has(member))
    const primary = members.find(member => mine.clauses[member] && saved.clauses[member]) ?? id
    groups.set(primary, members)
  }
  return groups
}
