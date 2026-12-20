// SPDX-License-Identifier: AGPL-3.0-only
import type { JSONContent } from "@tiptap/core"
import { diffWordsWithSpace } from "diff"
import type { ClauseNumbering } from "./clause-hierarchy.ts"
import { contractParagraphs } from "./contract.ts"
import { passageInlineText } from "./passage-inline-text.ts"

type PassageSource = { body: JSONContent; order: ClauseNumbering }
export type PassageRange = { start: number; end: number }
type InlineRange = PassageRange & { node: JSONContent }
export type PassageHighlights = ReadonlyMap<JSONContent, readonly PassageRange[]>
const wordingLimit = 24_000

const shortComparisonLimit = 2_048
const editLimit = 250

export function diffClauseWording(before: string, after: string) {
  const size = before.length + after.length
  if (size > wordingLimit) return undefined
  // Small comparisons have a bounded amount of work even if another task delays execution.
  const timeout = size > shortComparisonLimit ? 15 : undefined
  return diffWordsWithSpace(before, after, { maxEditLength: editLimit, timeout })
}

function indexPassage(source: PassageSource) {
  const chunks: string[] = []
  const inlines: InlineRange[] = []
  let length = 0

  for (const paragraph of contractParagraphs(source.body)) {
    for (const node of paragraph.content ?? []) {
      const text = passageInlineText(node, source.order)
      if (text.length + length > wordingLimit) return null
      if (text && node.type !== "hardBreak") inlines.push({ node, start: length, end: length + text.length })
      chunks.push(text)
      length += text.length
    }
    chunks.push("\n")
    length++
    if (length > wordingLimit) return null
  }
  return { text: chunks.join(""), inlines }
}

function highlightInlines(inlines: InlineRange[], differences: PassageRange[]): PassageHighlights {
  const highlights = new Map<JSONContent, PassageRange[]>()
  let first = 0
  for (const inline of inlines) {
    while (first < differences.length && differences[first].end <= inline.start) first++
    const ranges: PassageRange[] = []
    for (let index = first; index < differences.length && differences[index].start < inline.end; index++) {
      const change = differences[index]
      ranges.push({ start: Math.max(change.start, inline.start) - inline.start, end: Math.min(change.end, inline.end) - inline.start })
    }
    if (ranges.length > 0) highlights.set(inline.node, ranges)
  }
  return highlights
}

export function comparePassageWording(left: PassageSource, right: PassageSource) {
  const before = indexPassage(left)
  const after = indexPassage(right)
  if (!before || !after || before.text.length + after.text.length > wordingLimit) return { state: "manual" as const }
  if (before.text === after.text) return { state: "same" as const }

  const parts = diffClauseWording(before.text, after.text)
  if (!parts) return { state: "manual" as const }

  const leftChanges: PassageRange[] = []
  const rightChanges: PassageRange[] = []
  let leftOffset = 0
  let rightOffset = 0
  for (const { value, added, removed } of parts) {
    if (added || removed) {
      const start = value.length - value.trimStart().length
      const end = value.trimEnd().length
      if (start < end) {
        const offset = added ? rightOffset : leftOffset
        const differences = added ? rightChanges : leftChanges
        differences.push({ start: offset + start, end: offset + end })
      }
    }
    if (!added) leftOffset += value.length
    if (!removed) rightOffset += value.length
  }
  if (!leftChanges.length && !rightChanges.length) return { state: "same" as const }
  return { state: "highlighted" as const, highlights: [
    highlightInlines(before.inlines, leftChanges), highlightInlines(after.inlines, rightChanges),
  ] }
}
