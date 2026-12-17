// SPDX-License-Identifier: AGPL-3.0-only
import { references, targetClause, type ClauseId, type OrderedDraft } from "./contract.ts"

export type ClauseImpactPath = { clause: ClauseId; via: ClauseId[] }

export function clauseImpact(draft: OrderedDraft, start: ClauseId): ClauseImpactPath[] {
  const incoming = new Map(draft.order.map(id => [id, [] as ClauseId[]]))
  if (!incoming.has(start)) return []

  for (const id of draft.order) {
    const destinations = new Set(references(draft.clauses[id]).map(targetClause))
    for (const destination of destinations) incoming.get(destination)?.push(id)
  }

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
