// SPDX-License-Identifier: AGPL-3.0-only
import type { JSONContent } from "@tiptap/core"
import type { ClauseId, Draft, OrderedDraft } from "./contract.ts"
import { conflictingClauseMerges } from "./clause-merge-conflicts.ts"
import { applyChosenClauseParents, orderClauseBranches } from "./clause-hierarchy.ts"
import { mergeClause } from "./clause-merge.ts"
import { applyVariableValues, draftTextVariables, sameTextVariable, type TextVariable } from "./text-variables.ts"

export type DraftSide = "mine" | "saved"
type Choices = { order?: DraftSide; clauses: Partial<Record<ClauseId, DraftSide>>; variables?: Partial<Record<string, DraftSide>> }
type VariableConflict = { id: string; base: TextVariable | undefined; mine: TextVariable; saved: TextVariable }

function reconcileVariables(base: OrderedDraft, mine: OrderedDraft, saved: OrderedDraft, choices: Choices["variables"]) {
  const before = draftTextVariables(base)
  const yours = draftTextVariables(mine)
  const theirs = draftTextVariables(saved)
  const values = new Map<string, TextVariable>([...theirs, ...yours])
  const variableConflicts: VariableConflict[] = []
  for (const [id, local] of yours) {
    const remote = theirs.get(id)
    if (!remote || sameTextVariable(local, remote)) continue
    const previous = before.get(id)
    if (sameTextVariable(local, previous)) values.set(id, remote)
    else if (!sameTextVariable(remote, previous)) {
      variableConflicts.push({ id, base: previous, mine: local, saved: remote })
      values.set(id, choices?.[id] === "mine" ? local : remote)
    }
  }

  return { variableConflicts, base: applyVariableValues(base, values),
    mine: applyVariableValues(mine, values), saved: applyVariableValues(saved, values) }
}

// A shared value was chosen against the clauses that used it. Restore the previous value when a colleague has since changed one of them.
export function withoutStaleVariableUpdates(base: OrderedDraft, mine: OrderedDraft, saved: OrderedDraft) {
  const yours = draftTextVariables(mine)
  const theirs = draftTextVariables(saved)
  const stale = new Map<string, TextVariable>()
  for (const clause of base.order) {
    if (sameClauseWording(base.clauses[clause], saved.clauses[clause])) continue
    for (const [id, previous] of draftTextVariables({ order: [clause], clauses: base.clauses })) {
      const local = yours.get(id)
      const remote = theirs.get(id)
      if (local && !sameTextVariable(local, previous) && (!remote || sameTextVariable(remote, previous))) stale.set(id, previous)
    }
  }
  return { draft: applyVariableValues(mine, stale), restored: [...stale.values()].map(({ name }) => name) }
}

export function sameDraft(left: OrderedDraft, right: OrderedDraft) {
  return equal(left.order, right.order) && left.order.every(id => equal(left.clauses[id], right.clauses[id]))
}

function equal(left: unknown, right: unknown) {
  return left === right || JSON.stringify(left) === JSON.stringify(right)
}

// Compares a clause's heading and content, ignoring where it sits in the document.
export function sameClauseWording(left: JSONContent | undefined, right: JSONContent | undefined) {
  if (!left || !right) return false
  const wording = ({ content, attrs }: JSONContent) => [content, { ...attrs, parent: undefined }]
  return equal(wording(left), wording(right))
}

function completeOrder(primary: ClauseId[], secondary: ClauseId[], clauses: Draft) {
  const order = primary.filter(id => id in clauses)
  let next = order.length
  for (let index = secondary.length - 1; index >= 0; index--) {
    const id = secondary[index]
    if (!(id in clauses)) continue
    const existing = order.indexOf(id)
    if (existing < 0) order.splice(next, 0, id)
    else next = existing
  }
  return order
}

export function reconcileDraft(previous: OrderedDraft, local: OrderedDraft, remote: OrderedDraft, choices: Choices) {
  const { base, mine, saved, variableConflicts } = reconcileVariables(previous, local, remote, choices.variables)
  const shared = base.order.filter(id => id in mine.clauses && id in saved.clauses)
  const sharedIds = new Set(shared)
  const mineOrder = mine.order.filter(id => sharedIds.has(id))
  const savedOrder = saved.order.filter(id => sharedIds.has(id))
  const mineMoved = !equal(shared, mineOrder)
  const savedMoved = !equal(shared, savedOrder)
  const orderConflict = mineMoved && savedMoved && !equal(mineOrder, savedOrder)
  const conflicts: ClauseId[] = []
  const variants: Partial<Record<ClauseId, Record<DraftSide, JSONContent>>> = {}
  const clauses = {} as Draft
  const ids = new Set([...mine.order, ...saved.order])

  for (const id of ids) {
    const previous = base.clauses[id]
    const yours = mine.clauses[id]
    const theirs = saved.clauses[id]
    if (equal(yours, theirs) || equal(previous, theirs)) {
      if (yours) clauses[id] = yours
      continue
    }
    if (equal(previous, yours)) {
      if (theirs) clauses[id] = theirs
      continue
    }
    const candidate = previous && yours && theirs ? mergeClause(previous, yours, theirs) : undefined
    if (candidate && "draft" in candidate) {
      clauses[id] = candidate.draft
      continue
    }
    conflicts.push(id)
    if (candidate) variants[id] = candidate.variants
    const side = choices.clauses[id] ?? "saved"
    const selected = variants[id]?.[side] ?? (side === "mine" ? yours : theirs)
    if (selected) clauses[id] = selected
  }

  const mergeGroups = conflictingClauseMerges(base, mine, saved, new Set(conflicts))
  const grouped = new Set([...mergeGroups.values()].flat())
  const decisions = [...conflicts.filter(id => !grouped.has(id)), ...mergeGroups.keys()]
  const comparison = { conflicts: decisions, orderConflict, variants, variableConflicts, mergeGroups }
  if ((orderConflict && !choices.order) || decisions.some(id => !choices.clauses[id]) ||
    variableConflicts.some(field => !choices.variables?.[field.id])) return { ...comparison, draft: undefined }

  for (const [survivor, members] of mergeGroups) {
    const selected = choices.clauses[survivor] === "mine" ? mine.clauses : saved.clauses
    for (const member of members) {
      if (selected[member]) clauses[member] = selected[member]
      else delete clauses[member]
    }
  }
  const chooseMine = orderConflict ? choices.order === "mine" : mineMoved
  const preferred = chooseMine ? mine : saved
  const secondary = chooseMine ? saved : mine
  const sequence = completeOrder(preferred.order, secondary.order, clauses)
  const order = orderClauseBranches(sequence, clauses)
  if (order) return { ...comparison, draft: order.length ? { order, clauses } : undefined }

  const structuralConflict = { ...comparison, orderConflict: true }
  if (!choices.order) return { ...structuralConflict, draft: undefined }
  const chosen = choices.order === "mine" ? mine : saved
  const other = choices.order === "mine" ? saved : mine
  applyChosenClauseParents(sequence, clauses, chosen)
  const repaired = orderClauseBranches(completeOrder(chosen.order, other.order, clauses), clauses)
  return { ...structuralConflict, draft: repaired?.length ? { order: repaired, clauses } : undefined }
}
