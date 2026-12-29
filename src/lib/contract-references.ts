// SPDX-License-Identifier: AGPL-3.0-only
import type { JSONContent } from "@tiptap/core"
import { clauseOutline, type ClauseNumbering } from "./clause-hierarchy.ts"
import { excerpt, targetTitle, type ClauseId, type OrderedDraft, type ReferenceRelationship } from "./contract.ts"
import { readTextVariable, variableNameLimit } from "./text-variables.ts"

export type DestinationChange = "number" | "heading" | "wording" | "removed"

export type OutgoingReference = { id: string } & ({ available: false } | {
  available: true
  relationship: ReferenceRelationship
  contract: string
  project: string
  href: string
  revision: number
  /** Both are null for people who cannot review changes. */
  confirmedNumber: string | null
  confirmedWording: string | null
  number: string | null
  title: string
  excerpt: string
  changes: DestinationChange[]
})

export type IncomingReference = {
  id: string
  clause: ClauseId
  relationship: ReferenceRelationship
  contract: string
  project: string
  href: string
  source: ClauseId
  number: string
  title: string
  wording: string
  excerpt: string
}

export type ContractReferences = { outgoing: OutgoingReference[]; incoming: IncomingReference[] }
export type ReferenceContract = { projectId: string; contractId: string; title: string; project: string }
export type ReferenceDestination = { revision: number; clauses: { id: ClauseId; number: string; title: string }[] }

const clauseMention = /((?:clauses?|sections?|paragraphs?|пункт\p{L}*|п\.)\s+)(\d+(?:\.\d+)*)/giu

function escaped(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

function firstMention(wording: string) {
  return wording.matchAll(clauseMention).next().value?.[2]
}

/** Replaces the destination's number in stored wording. Other numbers, such as those in a title or a schedule, stay as written. */
export function currentReferenceWording(wording: string, confirmed: string | null, current: string | null) {
  if (current === null || confirmed === null || current === confirmed) return wording
  const mention = [...wording.matchAll(clauseMention)].find(match => match[2] === confirmed)
  if (mention) {
    const start = mention.index + mention[1].length
    return wording.slice(0, start) + current + wording.slice(start + confirmed.length)
  }
  const number = new RegExp(`(?<![\\d.])${escaped(confirmed)}(?!\\.?\\d)`, "g")
  return wording.match(number)?.length === 1 ? wording.replace(number, current) : wording
}

export function destinationChanges(confirmed: OrderedDraft, current: OrderedDraft, clause: ClauseId): DestinationChange[] {
  if (!current.clauses[clause]) return ["removed"]
  const before = clauseOutline(confirmed)
  const after = clauseOutline(current)
  const changes: DestinationChange[] = []
  if (before.get(clause)?.number !== after.get(clause)?.number) changes.push("number")
  if (targetTitle(clause, confirmed.clauses) !== targetTitle(clause, current.clauses)) changes.push("heading")
  // Number both versions alike, so renumbering another clause is not reported as new wording here.
  if (excerpt(confirmed.clauses[clause], after) !== excerpt(current.clauses[clause], after)) changes.push("wording")
  return changes
}

/** Returns each link identifier used in a clause with its stored wording. */
export function storedReferences(content: JSONContent, known: ReadonlySet<string>) {
  const found = new Map<string, string>()
  function collect(node: JSONContent) {
    if (node.type === "textVariable") {
      const field = readTextVariable(node.attrs)
      if (field && known.has(field.id)) found.set(field.id, field.value)
    }
    node.content?.forEach(collect)
  }
  collect(content)
  return found
}

export function referenceVariable(id: string, wording: string) {
  return readTextVariable({ id, value: wording, name: wording.trim().slice(0, variableNameLimit) })
}

/** Restoring an earlier revision can bring back a number that an editor has already replaced. */
function earlierNumber(reference: OutgoingReference & { available: true }, wording: string) {
  const { confirmedWording } = reference
  return confirmedWording !== null && firstMention(wording) !== firstMention(confirmedWording)
}

export function reviewedWording(reference: OutgoingReference, wording: string) {
  if (!reference.available) return wording
  const base = reference.confirmedWording !== null && earlierNumber(reference, wording) ? reference.confirmedWording : wording
  return currentReferenceWording(base, reference.confirmedNumber, reference.number)
}

export function needsReview(reference: OutgoingReference, wording: string) {
  return reference.available && (reference.changes.length > 0 || earlierNumber(reference, wording))
}

export function renumberedIncoming(incoming: readonly IncomingReference[], before: ClauseNumbering, after: ClauseNumbering) {
  const number = (numbering: ClauseNumbering, id: ClauseId) => "get" in numbering ? numbering.get(id)?.number : numbering.indexOf(id)
  return incoming.filter(reference => number(before, reference.clause) !== number(after, reference.clause))
}
