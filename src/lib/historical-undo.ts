// SPDX-License-Identifier: AGPL-3.0-only
import { references, targetClause, type OrderedDraft } from "./contract.ts"
import { reconcileDraft } from "./draft-merge.ts"
import { compareSnapshots } from "./snapshots.ts"

export function previewHistoricalUndo(before: OrderedDraft, changed: OrderedDraft, current: OrderedDraft) {
  const inverse = reconcileDraft(changed, before, current, { clauses: {} })
  if (inverse.conflicts.length || inverse.orderConflict || inverse.variableConflicts.length) {
    return { status: "conflict", clauses: inverse.conflicts, orderConflict: inverse.orderConflict,
      variables: inverse.variableConflicts } as const
  }
  if (!inverse.draft) return { status: "empty" } as const

  const proposed = inverse.draft
  const dependencies = proposed.order.flatMap(clause => {
    const targets = new Set(references(proposed.clauses[clause]))
    const alreadyBroken = new Set(current.clauses[clause] ?
      references(current.clauses[clause]).filter(target => !current.clauses[targetClause(target)]) : [])
    return [...targets].filter(target => !proposed.clauses[targetClause(target)] && !alreadyBroken.has(target))
      .map(target => ({ clause, target }))
  })
  const changes = compareSnapshots(current, proposed)
  return dependencies.length ? { status: "dependencies", dependencies } as const :
    { status: "ready", changes, draft: proposed } as const
}
