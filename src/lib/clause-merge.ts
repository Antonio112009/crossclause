// SPDX-License-Identifier: AGPL-3.0-only
import type { JSONContent } from "@tiptap/core"
import { diffArrays } from "diff"

type Token = { nodes: JSONContent[]; key: string }
type TextNode = JSONContent & { text: string }
type Change = { start: number; end: number; tokens: Token[] }
type ClauseMerge = { draft: JSONContent } | { variants: { mine: JSONContent; saved: JSONContent } }

// Keep a formatted amount together even when two editors change different digits.
const contents = /(?:\p{Sc}[ \u00a0\u202f]?)?\p{Nd}+(?:[.,\u00a0\u202f]\p{Nd}+)*(?:[ \u00a0\u202f]?\p{Sc})?|[\p{L}\p{M}]+(?:['’][\p{L}\p{M}]+)*|\s+|./gsu
const same = (left: unknown, right: unknown) => left === right || JSON.stringify(left) === JSON.stringify(right)

function tokensFor(body: JSONContent): Token[] {
  const tokens: Token[] = []
  const emit = (nodes: JSONContent[]) => tokens.push({ nodes, key: JSON.stringify(nodes) })
  for (const paragraph of body.content ?? []) {
    if (paragraph.type !== "paragraph") {
      emit([paragraph])
      continue
    }
    const { content, ...marker } = paragraph
    emit([marker])
    let runs: TextNode[] = []

    function flushText() {
      const text = runs.map(run => run.text).join("")
      let runIndex = 0
      let runStart = 0
      for (const match of text.matchAll(contents)) {
        const parts: TextNode[] = []
        const end = match.index + match[0].length
        let offset = match.index
        while (offset < end) {
          const run = runs[runIndex]
          const runEnd = runStart + run.text.length
          const next = Math.min(end, runEnd)
          parts.push({ ...run, text: run.text.slice(offset - runStart, next - runStart) })
          offset = next
          if (offset === runEnd) {
            runStart = runEnd
            runIndex++
          }
        }
        emit(parts)
      }
      runs = []
    }

    for (const node of content ?? []) {
      if (node.type === "text" && node.text) runs.push({ ...node, text: node.text })
      else {
        if (runs.length) flushText()
        emit([node])
      }
    }
    if (runs.length) flushText()
  }
  return tokens
}

function changesFrom(base: Token[], edited: Token[]) {
  const parts = diffArrays(base, edited, { comparator: (left, right) => left.key === right.key, maxEditLength: 512 })
  if (!parts) return
  const changes: Change[] = []
  let position = 0
  let pending: Change | undefined
  for (const part of parts) {
    if (!part.removed && !part.added) {
      pending = undefined
      position += part.value.length
      continue
    }
    if (!pending) {
      pending = { start: position, end: position, tokens: [] }
      changes.push(pending)
    }
    if (part.removed) {
      position += part.value.length
      pending.end = position
    } else {
      for (const token of part.value) pending.tokens.push(token)
    }
  }
  return changes
}

function overlap(left: Change, right: Change) {
  if (left.start === left.end || right.start === right.end) {
    return left.start <= right.end && right.start <= left.end
  }
  return left.start < right.end && right.start < left.end
}

function equalChange(left: Change, right: Change) {
  return left.start === right.start && left.end === right.end && left.tokens.length === right.tokens.length &&
    left.tokens.every((value, index) => value.key === right.tokens[index].key)
}

function applyChanges(base: Token[], changes: Change[], attrs: JSONContent["attrs"]): JSONContent | undefined {
  const content: JSONContent[] = []
  let paragraph: JSONContent | undefined

  function append(tokens: Token[]) {
    for (const token of tokens) {
      for (const node of token.nodes) {
        if (node.type === "paragraph") {
          paragraph = { ...node }
          content.push(paragraph)
          continue
        }
        if (node.type === "orderedList" || node.type === "bulletList" || node.type === "table") {
          content.push(node)
          paragraph = undefined
          continue
        }
        if (!paragraph) return false
        const children = paragraph.content ??= []
        const previous = children.at(-1)
        if (previous?.type === "text" && node.type === "text" && same(previous.marks, node.marks)) {
          previous.text = (previous.text ?? "") + node.text
        } else children.push({ ...node })
      }
    }
    return true
  }

  let position = 0
  for (const change of changes.sort((left, right) => left.start - right.start)) {
    if (position > change.start || !append(base.slice(position, change.start)) || !append(change.tokens)) return
    position = change.end
  }
  if (!append(base.slice(position)) || !content.length) return
  return attrs ? { type: "doc", content, attrs } : { type: "doc", content }
}

function mergeAttributePart<T>(base: T, mine: T, saved: T) {
  const localChanged = !same(base, mine)
  const remoteChanged = !same(base, saved)
  return {
    mine: localChanged ? mine : saved,
    saved: remoteChanged ? saved : mine,
    conflict: localChanged && remoteChanged && !same(mine, saved),
  }
}

function clauseAttributes(heading: NonNullable<JSONContent["attrs"]>, origins: unknown, parent: unknown): JSONContent["attrs"] {
  const attrs = { ...heading, ...(origins !== undefined && { origins }), ...(parent != null && { parent }) }
  return Object.keys(attrs).length ? attrs : undefined
}

export function mergeClause(base: JSONContent, mine: JSONContent, saved: JSONContent): ClauseMerge | undefined {
  const original = tokensFor(base)
  const myChanges = changesFrom(original, tokensFor(mine))
  const savedChanges = changesFrom(original, tokensFor(saved))
  if (!myChanges || !savedChanges) return

  const contestedMine = new Set<Change>()
  const contestedSaved = new Set<Change>()
  const duplicate = new Set<Change>()
  for (const local of myChanges) {
    for (const remote of savedChanges) {
      if (!overlap(local, remote)) continue
      if (equalChange(local, remote)) duplicate.add(remote)
      else {
        contestedMine.add(local)
        contestedSaved.add(remote)
      }
    }
  }

  const { origins: baseOrigins, parent: baseParent, ...baseHeading } = base.attrs ?? {}
  const { origins: localOrigins, parent: localParent, ...localHeading } = mine.attrs ?? {}
  const { origins: remoteOrigins, parent: remoteParent, ...remoteHeading } = saved.attrs ?? {}
  const heading = mergeAttributePart(baseHeading, localHeading, remoteHeading)
  const parent = mergeAttributePart(baseParent, localParent, remoteParent)
  const origins = mergeAttributePart(baseOrigins, localOrigins, remoteOrigins)
  const originsChanged = !same(baseOrigins, localOrigins) || !same(baseOrigins, remoteOrigins)
  if (origins.conflict || (originsChanged && contestedMine.size)) {
    // The chosen wording and its structural origins must come from the same version.
    return { variants: { mine, saved } }
  }
  const remoteUnique = savedChanges.filter(change => !duplicate.has(change))
  const myChoice = applyChanges(original, [...myChanges, ...remoteUnique.filter(change => !contestedSaved.has(change))],
    clauseAttributes(heading.mine, origins.mine, parent.mine))
  if (!myChoice) return
  if (!contestedMine.size && !heading.conflict && !parent.conflict) return { draft: myChoice }

  const savedChoice = applyChanges(original, [...myChanges.filter(change => !contestedMine.has(change)), ...remoteUnique],
    clauseAttributes(heading.saved, origins.saved, parent.saved))
  return savedChoice ? { variants: { mine: myChoice, saved: savedChoice } } : undefined
}
