// SPDX-License-Identifier: AGPL-3.0-only
import type { JSONContent } from "@tiptap/core"
import { readTextVariable } from "./text-variables.ts"
import type { ClauseNumbering } from "./clause-hierarchy.ts"
import { contractParagraphs, excerpt, isClauseId, isTarget, referenceRelationship, referenceRelationshipLabels,
  referenceWording, targetClause, type ClauseId, type OrderedDraft, type ReferenceRelationship } from "./contract.ts"

export type MapLink = { from: ClauseId; to: ClauseId; types: ReferenceRelationship[] }
export type UnresolvedLink = { from: ClauseId; target: ClauseId; wording?: string }

export const linkTypes = Object.keys(referenceRelationshipLabels) as ReferenceRelationship[]

function referenceNodes(content: JSONContent): JSONContent[] {
  if (content.type === "reference") return isTarget(content.attrs?.target) ? [content] : []
  return (content.content ?? []).flatMap(referenceNodes)
}

export function linkMap(draft: OrderedDraft) {
  const present = new Set(draft.order)
  const links: MapLink[] = []
  const unresolved: UnresolvedLink[] = []
  for (const from of draft.order) {
    const destinations = new Map<ClauseId, Set<ReferenceRelationship>>()
    const missing = new Map<ClauseId, UnresolvedLink>()
    for (const { attrs } of referenceNodes(draft.clauses[from])) {
      const to = targetClause(attrs!.target)
      if (!present.has(to)) {
        const wording = referenceWording(attrs!.wording) ?? missing.get(to)?.wording
        missing.set(to, { from, target: to, ...(wording && { wording }) })
        continue
      }
      if (to === from) continue
      const recorded = referenceRelationship(attrs!.relationship)
      const types = destinations.get(to) ?? new Set()
      types.add(recorded === "cross-reference" && !isClauseId(attrs!.target) ? "definition" : recorded)
      destinations.set(to, types)
    }
    for (const [to, types] of destinations) links.push({ from, to, types: linkTypes.filter(type => types.has(type)) })
    unresolved.push(...missing.values())
  }
  return { links, unresolved }
}

// A chain ends at the last step the working draft still supports.
export function currentChain<Id extends string>(chain: readonly Id[], order: readonly Id[], links: readonly { from: Id; to: Id }[]) {
  const end = chain.findIndex((id, index) => index === 0 ? !order.includes(id)
    : !links.some(link => link.from === chain[index - 1] && link.to === id))
  return end < 0 ? [...chain] : chain.slice(0, end)
}

const contextLength = 90

export type LinkQuote = { before: string; words: string; after: string }

function quote(body: JSONContent, numbering: ClauseNumbering, refers: (node: JSONContent) => boolean): LinkQuote | undefined {
  for (const paragraph of contractParagraphs(body)) {
    const nodes = paragraph.content ?? []
    const index = nodes.findIndex(refers)
    if (index < 0) continue
    const text = (part: JSONContent[]) => excerpt({ type: "paragraph", content: part }, numbering)
    const before = text(nodes.slice(0, index))
    const after = text(nodes.slice(index + 1))
    return {
      before: before.length > contextLength ? "…" + before.slice(-contextLength) : before,
      words: text([nodes[index]]),
      after: after.length > contextLength ? after.slice(0, contextLength) + "…" : after,
    }
  }
}

export function linkExcerpt(body: JSONContent, destination: ClauseId, numbering: ClauseNumbering) {
  return quote(body, numbering, node => node.type === "reference" && isTarget(node.attrs?.target) &&
    targetClause(node.attrs.target) === destination)
}

/** Quotes the words that refer to a clause of another contract. */
export function referenceExcerpt(body: JSONContent, reference: string, numbering: ClauseNumbering) {
  return quote(body, numbering, node => node.type === "textVariable" && readTextVariable(node.attrs)?.id === reference)
}
