// SPDX-License-Identifier: AGPL-3.0-only
import { contractParagraphs, references, targetClause, targetTitle, type ClauseId, type OrderedDraft } from "./contract.ts"

import type { StarterTemplate } from "./starter-templates.ts"

export const integrityRulesVersion = 2

type IntegrityFinding = {
  clause: ClauseId
  heading: string
} & ({ kind: "empty-clause" } | { kind: "broken-reference"; count: number })

export const integrityCoverageGaps = "Coverage gaps include schedule contents and structured fields."

export function integrityFindingLabel(finding: IntegrityFinding) {
  if (finding.kind === "empty-clause") return "Empty clause"
  return finding.count + " unresolved internal " + (finding.count === 1 ? "reference" : "references")
}

export function checkDraftIntegrity(draft: OrderedDraft) {
  const findings: IntegrityFinding[] = []
  const present = new Set(draft.order)
  for (const [index, clause] of draft.order.entries()) {
    const body = draft.clauses[clause]
    const heading = `${index + 1}. ${targetTitle(clause, draft.clauses)}`
    const hasContent = contractParagraphs(body).some(paragraph => paragraph.content?.some(inline =>
      inline.type === "reference" || (inline.type === "text" && inline.text?.trim()),
    ))
    if (!hasContent) findings.push({ kind: "empty-clause", clause, heading })

    const missing = new Set(references(body).map(targetClause).filter(target => !present.has(target)))
    const count = missing.size
    if (count) findings.push({ kind: "broken-reference", clause, heading, count })
  }
  return { coveredClauses: draft.order.length, findings }
}

export function checkStarterSections(draft: OrderedDraft, starter: StarterTemplate | null | undefined) {
  if (!starter) return null
  const headings = new Set(draft.order.map(clause =>
    draft.clauses[clause].attrs?.originalTitle ?? targetTitle(clause, draft.clauses),
  ))
  return {
    title: starter.title,
    version: starter.version,
    missing: starter.clauses.filter(heading => !headings.has(heading)),
  }
}
