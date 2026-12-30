// SPDX-License-Identifier: AGPL-3.0-only
import { clauseOutline } from "./clause-hierarchy.ts"
import { excerpt, references, referenceRelationships, targetClause, targetTitle, type ClauseId } from "./contract.ts"
import { dependentWording } from "./dependent-wording.ts"
import type { ConfirmedDraft } from "./draft-save.ts"
import type { ScenarioLink, ScenarioPassage } from "./scenarios.ts"

export function scenarioFrame({ revision, draft }: ConfirmedDraft) {
  const outline = clauseOutline(draft)
  const byId = new Map<ClauseId, ScenarioPassage>()
  const dependencies = new Map<ClauseId, Set<ClauseId>>()
  const terms = new Map<ClauseId, string>()
  for (const clause of draft.order) {
    const content = draft.clauses[clause]
    const title = targetTitle(clause, draft.clauses)
    const placement = outline.get(clause)!
    const label = placement.number + ". " + title
    const text = excerpt(content, outline)
    byId.set(clause, { clause, label, text })
    const marked = dependentWording(content, clause)
    const targets = new Set([...references(content).map(targetClause), ...marked.map(item => item.target)])
    if (placement.parent) targets.add(placement.parent)
    dependencies.set(clause, targets)
    terms.set(clause, JSON.stringify([title, text, placement.parent, marked,
      Array.from(referenceRelationships(content), ([id, kinds]) => [id, [...kinds]])]))
  }
  return { revision, byId, dependencies, terms, passages: [...byId.values()] }
}

export type ScenarioFrame = ReturnType<typeof scenarioFrame>

export function scenarioEdits(before: ScenarioFrame, after: ScenarioFrame) {
  const changed = new Set([...before.terms.keys(), ...after.terms.keys()])
  for (const clause of changed) if (before.terms.get(clause) === after.terms.get(clause)) changed.delete(clause)
  return changed
}

// A definition can also mention a scenario directly. Retain a path to its
// dependant in that case, even when both clauses have their own evidence.
export function impactPaths(frame: ScenarioFrame, evidence: Set<ClauseId>, changed: Set<ClauseId>) {
  if (!changed.size) return []
  type Step = { clause: ClauseId; root: ClauseId; next?: Step }
  const queue: Step[] = [...evidence].filter(id => frame.byId.has(id)).map(clause => ({ clause, root: clause }))
  const reached = new Set<ClauseId>()
  const paths = new Map<ClauseId, ScenarioLink[]>()
  for (const step of queue) {
    if (changed.has(step.clause)) {
      const path: ScenarioLink[] = []
      for (let s: Step | undefined = step; s; s = s.next) path.push(frameLink(frame, s.clause))
      const text = frame.byId.get(step.clause)!.text
      path[0].excerpt = text.length > 240 ? text.slice(0, 239) + "…" : text
      paths.set(step.clause, path)
    }
    for (const target of frame.dependencies.get(step.clause) ?? []) {
      if (target === step.root || reached.has(target) || !frame.byId.has(target)) continue
      reached.add(target)
      queue.push({ clause: target, root: step.root, next: step })
    }
  }
  return [...paths.values()]
}

export function frameLink(frame: ScenarioFrame, clause: ClauseId): ScenarioLink {
  return { clause, label: frame.byId.get(clause)!.label, revision: frame.revision }
}
