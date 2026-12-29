// SPDX-License-Identifier: AGPL-3.0-only
import { dependencyTargets } from "./dependent-wording.ts"
import { references, targetClause, type ClauseId, type OrderedDraft } from "./contract.ts"

export type ClauseImpactPath = { clause: ClauseId; via: ClauseId[] }

function incomingLinks(draft: OrderedDraft) {
  const incoming = new Map(draft.order.map(id => [id, [] as ClauseId[]]))
  for (const id of draft.order) {
    const destinations = new Set([...references(draft.clauses[id]).map(targetClause), ...dependencyTargets(draft.clauses[id], id)])
    for (const destination of destinations) incoming.get(destination)?.push(id)
  }
  return incoming
}

export function clauseImpact(draft: OrderedDraft, start: ClauseId): ClauseImpactPath[] {
  if (!draft.order.includes(start)) return []
  const incoming = incomingLinks(draft)
  const pending = [start]
  const paths = new Map<ClauseId, ClauseId[]>([[start, []]])
  const affected: ClauseImpactPath[] = []
  for (const current of pending) {
    for (const dependant of incoming.get(current) ?? []) {
      if (paths.has(dependant)) continue
      const via = current === start ? [] : [current, ...(paths.get(current) ?? [])]
      paths.set(dependant, via)
      pending.push(dependant)
      affected.push({ clause: dependant, via })
    }
  }
  return affected
}

export function relatedClauseIds(draft: OrderedDraft, clause: ClauseId) {
  const body = draft.clauses[clause]
  if (!body) return []
  const related = new Set([...references(body).map(targetClause), ...dependencyTargets(body, clause)])
  for (const path of clauseImpact(draft, clause)) related.add(path.clause)
  return draft.order.filter(id => id !== clause && related.has(id))
}

export function clausesAffectedByEdits(checked: OrderedDraft, current: OrderedDraft) {
  const all = new Set([...checked.order, ...current.order])
  const changed = [...all].filter(id => JSON.stringify(checked.clauses[id]) !== JSON.stringify(current.clauses[id]))
  const affected = new Set(changed)
  if (!changed.length) return affected

  for (const draft of [checked, current]) {
    const incoming = incomingLinks(draft)
    const pending = [...changed]
    const visited = new Set(changed)
    for (const id of pending) {
      for (const dependant of incoming.get(id) ?? []) {
        if (visited.has(dependant)) continue
        visited.add(dependant)
        affected.add(dependant)
        pending.push(dependant)
      }
    }
  }
  return affected
}
