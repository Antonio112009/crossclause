// SPDX-License-Identifier: AGPL-3.0-only
import type { Editor, JSONContent } from "@tiptap/core"
import { closeHistory } from "@tiptap/pm/history"
import type { Node as ProseMirrorNode } from "@tiptap/pm/model"
import type { Selection } from "@tiptap/pm/state"
import { clauseAt, contractParagraphs, dependencyMark, isClauseId, referenceRelationship, type ClauseId, type ReferenceRelationship } from "./contract.ts"

export type Dependency = { target: ClauseId; relationship: ReferenceRelationship }
/** Inline nodes `start` to `end`, exclusive, of a paragraph hold the wording. */
export type DependentWording = Dependency & { paragraph: number; start: number; end: number }

/** Lists marked passages in document order. Dependencies of a clause on itself have no meaning and are left out. */
export function dependentWording(content: JSONContent, own: ClauseId): DependentWording[] {
  return contractParagraphs(content).flatMap((block, paragraph) => {
    const found: DependentWording[] = []
    const open = new Map<string, DependentWording>()
    block.content?.forEach((node, index) => {
      const present = new Set<string>()
      for (const { type, attrs } of node.marks ?? []) {
        if (type !== dependencyMark || !isClauseId(attrs?.target) || attrs.target === own) continue
        const relationship = referenceRelationship(attrs.relationship)
        const key = `${attrs.target} ${relationship}`
        present.add(key)
        const passage = open.get(key)
        if (passage) passage.end = index + 1
        else {
          const added = { target: attrs.target, relationship, paragraph, start: index, end: index + 1 }
          open.set(key, added)
          found.push(added)
        }
      }
      // A reference, footnote or variable inserted inside a passage does not divide it.
      if (node.type === "text" || present.size) for (const key of open.keys()) if (!present.has(key)) open.delete(key)
    })
    return found
  })
}

export function dependencyTargets(content: JSONContent, own: ClauseId) {
  return new Set(dependentWording(content, own).map(({ target }) => target))
}

export type DependencyRange = { clause: ClauseId; from: number; to: number }

/** The selected words, without the spaces around them, when they lie within one paragraph. */
export function dependencySelection({ $from, $to }: Selection): DependencyRange | null {
  const clause = clauseAt($from)
  if (!clause || !$from.sameParent($to) || !$from.parent.inlineContent) return null
  const words = $from.parent.textBetween($from.parentOffset, $to.parentOffset, "", "\uFFFC")
  if (!words.trim()) return null
  return { clause, from: $from.pos + words.length - words.trimStart().length, to: $to.pos - words.length + words.trimEnd().length }
}

/** Finds the marked passages of a clause with their positions in the open document. */
export function dependencyRanges(doc: ProseMirrorNode, clause: ClauseId): (Dependency & DependencyRange)[] {
  const ranges: (Dependency & DependencyRange)[] = []
  doc.forEach((section, offset) => {
    if (section.attrs.id !== clause) return
    const paragraphs: { node: ProseMirrorNode; start: number }[] = []
    section.descendants((node, position) => {
      if (!node.isTextblock) return
      paragraphs.push({ node, start: offset + position + 2 })
      return false
    })
    for (const { target, relationship, paragraph, start, end } of dependentWording(section.toJSON(), clause)) {
      const { node, start: base } = paragraphs[paragraph]
      const position = (index: number) => {
        let at = base
        for (let child = 0; child < index; child++) at += node.child(child).nodeSize
        return at
      }
      ranges.push({ clause, target, relationship, from: position(start), to: position(end) })
    }
  })
  return ranges
}

/** Replaces one marked passage with another as a single step in the edit history. */
export function changeDependency(editor: Editor, doc: ProseMirrorNode, previous: (Dependency & DependencyRange) | null,
  next: (Dependency & DependencyRange) | null): "saved" | "stale" | "unchanged" | "unavailable" {
  if (!editor.isEditable || !editor.state.doc.eq(doc)) return "stale"
  const mark = ({ target, relationship }: Dependency) => editor.schema.marks[dependencyMark].create({ target, relationship })
  const transaction = closeHistory(editor.state.tr)
  if (previous) transaction.removeMark(previous.from, previous.to, mark(previous))
  if (next) {
    transaction.addMark(next.from, next.to, mark(next))
    // Wording in code style accepts no other mark.
    if (!dependencyRanges(transaction.doc, next.clause).some(range => range.target === next.target &&
      range.relationship === next.relationship && range.from <= next.from && range.to >= next.to)) return "unavailable"
  }
  if (transaction.doc.eq(editor.state.doc)) return "unchanged"
  editor.view.dispatch(transaction)
  editor.view.dispatch(closeHistory(editor.state.tr))
  return "saved"
}
