// SPDX-License-Identifier: AGPL-3.0-only
import type { JSONContent } from "@tiptap/core"
import type { ClauseNumbering } from "./clause-hierarchy.ts"
import { contractParagraphs, excerpt, isTarget, referenceWording, targetClause, type ClauseId } from "./contract.ts"

const contextLength = 100

export type UnresolvedReferenceExcerpt = { before: string; label: string; after: string }

function tailContext(text: string) {
  const characters = Array.from(text)
  return characters.length > contextLength ? "…" + characters.slice(-contextLength).join("") : text
}

function headContext(text: string) {
  const characters = Array.from(text)
  return characters.length > contextLength ? characters.slice(0, contextLength).join("") + "…" : text
}

export function unresolvedReferenceExcerpts(
  content: JSONContent, numbering: ClauseNumbering, missing: readonly ClauseId[],
): UnresolvedReferenceExcerpt[] {
  const remaining = new Set(missing)
  const evidence: UnresolvedReferenceExcerpt[] = []
  for (const paragraph of contractParagraphs(content)) {
    if (!remaining.size) break
    let passage = ""
    const matches: { start: number; end: number; label: string }[] = []
    for (const inline of paragraph.content ?? []) {
      const rendered = excerpt({ type: "paragraph", content: [inline] }, numbering)
      if (inline.type === "reference" && isTarget(inline.attrs?.target) && remaining.delete(targetClause(inline.attrs.target))) {
        const wording = referenceWording(inline.attrs.wording)
        matches.push({
          start: passage.length,
          end: passage.length + rendered.length,
          label: wording ? wording + " (unresolved reference)" : rendered,
        })
      }
      passage += rendered
    }
    for (const { start, end, label } of matches) {
      evidence.push({
        before: tailContext(passage.slice(0, start)),
        label,
        after: headContext(passage.slice(end)),
      })
    }
  }
  return evidence
}
