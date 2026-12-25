// SPDX-License-Identifier: AGPL-3.0-only
import { clauseOutline } from "./clause-hierarchy.ts"
import { storedReferences } from "./contract-references.ts"
import { targetTitle, type ClauseId, type OrderedDraft } from "./contract.ts"
import { linkMap } from "./link-map.ts"

export type BrokenLink = { clause: ClauseId; number: string; title: string; wording?: string }

/** Lists links to removed clauses. `removed` holds the references whose destination is gone from another contract. */
export function brokenLinks(draft: OrderedDraft, removed: ReadonlySet<string>): BrokenLink[] {
  const outline = clauseOutline(draft)
  const own = Map.groupBy(linkMap(draft).unresolved.filter(link => !link.dependent), link => link.from)
  return draft.order.flatMap(clause => {
    const wordings = [
      ...(own.get(clause) ?? []).map(link => link.wording),
      ...[...storedReferences(draft.clauses[clause], removed)].map(([, wording]) => wording),
    ]
    return wordings.map(wording => ({ clause, number: String(outline.get(clause)!.number),
      title: targetTitle(clause, draft.clauses), ...(wording && { wording }) }))
  })
}
