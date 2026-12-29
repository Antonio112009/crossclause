// SPDX-License-Identifier: AGPL-3.0-only
import type { JSONContent } from "@tiptap/core"
import { readTextVariable } from "./text-variables.ts"
import { clauseOutline, type ClauseNumbering } from "./clause-hierarchy.ts"
import { dependentWording } from "./dependent-wording.ts"
import { contractParagraphs, excerpt, isClauseId, isTarget, referenceRelationship, referenceRelationshipLabels,
  referenceWording, targetClause, type ClauseId, type OrderedDraft, type ReferenceRelationship } from "./contract.ts"

export type MapLink = { from: ClauseId; to: ClauseId; types: ReferenceRelationship[]
  /** Marked wording depends on the clause, with or without an explicit reference. */
  dependent?: true }
export type UnresolvedLink = { from: ClauseId; target: ClauseId; wording?: string; dependent?: true }

export const linkTypes = Object.keys(referenceRelationshipLabels) as ReferenceRelationship[]

function referenceNodes(content: JSONContent): JSONContent[] {
  if (content.type === "reference") return isTarget(content.attrs?.target) ? [content] : []
  return (content.content ?? []).flatMap(referenceNodes)
}

export function linkMap(draft: OrderedDraft) {
  const present = new Set(draft.order)
  const outline = clauseOutline(draft)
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
    const dependent = new Set<ClauseId>()
    for (const { target, relationship, ...passage } of dependentWording(draft.clauses[from], from)) {
      if (present.has(target)) {
        dependent.add(target)
        destinations.set(target, (destinations.get(target) ?? new Set()).add(relationship))
      } else if (!missing.has(target)) {
        const words = passageText(draft.clauses[from], passage, outline)
        missing.set(target, { from, target, dependent: true,
          wording: words.length > contextLength ? words.slice(0, contextLength) + "…" : words })
      }
    }
    for (const [to, types] of destinations) {
      links.push({ from, to, types: linkTypes.filter(type => types.has(type)), ...(dependent.has(to) && { dependent: true }) })
    }
    unresolved.push(...missing.values())
  }
  return { links, unresolved }
}

const contextLength = 90

export type LinkQuote = { before: string; words: string; after: string }
type Passage = { paragraph: number; start: number; end: number }

function passageText(body: JSONContent, { paragraph, start, end }: Passage, numbering: ClauseNumbering) {
  return excerpt({ type: "paragraph", content: contractParagraphs(body)[paragraph]?.content?.slice(start, end) }, numbering)
}

function quotePassage(body: JSONContent, passage: Passage, numbering: ClauseNumbering): LinkQuote {
  const { paragraph, start, end } = passage
  const before = passageText(body, { paragraph, start: 0, end: start }, numbering)
  const after = passageText(body, { paragraph, start: end, end: Infinity }, numbering)
  return {
    before: before.length > contextLength ? "…" + before.slice(-contextLength) : before,
    words: passageText(body, passage, numbering),
    after: after.length > contextLength ? after.slice(0, contextLength) + "…" : after,
  }
}

function quote(body: JSONContent, numbering: ClauseNumbering, refers: (node: JSONContent) => boolean): LinkQuote | undefined {
  for (const [paragraph, { content }] of contractParagraphs(body).entries()) {
    const start = content?.findIndex(refers) ?? -1
    if (start >= 0) return quotePassage(body, { paragraph, start, end: start + 1 }, numbering)
  }
}

/** Quotes the words that refer to a clause of the same contract, or else the wording marked as depending on it. */
export function linkExcerpt(body: JSONContent, destination: ClauseId, numbering: ClauseNumbering, own?: ClauseId) {
  const explicit = quote(body, numbering, node => node.type === "reference" && isTarget(node.attrs?.target) &&
    targetClause(node.attrs.target) === destination)
  if (explicit || !own) return explicit
  const dependent = dependentWording(body, own).find(({ target }) => target === destination)
  return dependent && quotePassage(body, dependent, numbering)
}

/** Quotes the words that refer to a clause of another contract. */
export function referenceExcerpt(body: JSONContent, reference: string, numbering: ClauseNumbering) {
  return quote(body, numbering, node => node.type === "textVariable" && readTextVariable(node.attrs)?.id === reference)
}
