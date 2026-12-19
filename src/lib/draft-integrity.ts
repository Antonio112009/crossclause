// SPDX-License-Identifier: AGPL-3.0-only
import { contractParagraphs, references, targetClause, targetTitle, type ClauseId, type OrderedDraft } from "./contract.ts"

import type { StarterTemplate } from "./starter-templates.ts"

export const integrityRulesVersion = 2
export const integrityScheduleLimit = 10

type IntegrityFinding = {
  clause: ClauseId
  heading: string
} & ({ kind: "empty-clause" } | { kind: "broken-reference"; count: number; missing: ClauseId[] })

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
      inline.type === "reference" || inline.type === "textVariable" || (inline.type === "text" && inline.text?.trim()),
    ))
    if (!hasContent) findings.push({ kind: "empty-clause", clause, heading })

    const missing = new Set(references(body).map(targetClause).filter(target => !present.has(target)))
    const count = missing.size
    if (count) findings.push({ kind: "broken-reference", clause, heading, count, missing: [...missing].sort() })
  }
  return { coveredClauses: draft.order.length, findings }
}

export type IntegrityStarter = Pick<StarterTemplate, "title" | "version" | "clauses">

export function checkStarterSections(draft: OrderedDraft, starter: IntegrityStarter | null | undefined) {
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

export const findingCategories = {
  "broken-reference": "Unresolved reference",
  "empty-clause": "Empty clause",
  "missing-section": "Missing starter section",
} as const

export const findingSeverities = {
  action: "Action required",
  review: "Needs review",
} as const

type FindingCategory = keyof typeof findingCategories
const findingGuidance: Record<FindingCategory, { severity: keyof typeof findingSeverities; consequence: string; next: string }> = {
  "broken-reference": {
    severity: "action",
    consequence: "The cited destination is absent from the saved revision. A reader cannot follow the reference.",
    next: "Restore the destination or update the reference to the intended clause.",
  },
  "empty-clause": {
    severity: "review",
    consequence: "The saved heading has no body text. The reader cannot tell what the parties intended here.",
    next: "Add the agreed wording or decide whether to remove the heading.",
  },
  "missing-section": {
    severity: "review",
    consequence: "This saved revision omits a heading from its starter outline. Check whether the agreement covers its subject elsewhere.",
    next: "Restore the section or record why the agreement omits it.",
  },
}

export function integrityReviewFindings(findings: IntegrityFinding[], missing: readonly string[]) {
  return [
    ...findings.map(finding => ({
      ...finding,
      id: `${finding.clause}:${finding.kind}`,
      label: integrityFindingLabel(finding),
      ...findingGuidance[finding.kind],
    })),
    ...missing.map(heading => ({
      id: `missing:${heading}`, kind: "missing-section" as const, heading, clause: undefined,
      label: findingCategories["missing-section"],
      ...findingGuidance["missing-section"],
    })),
  ]
}

export function compareIntegrityFindings(current: OrderedDraft, proposed: OrderedDraft, starter: StarterTemplate | null | undefined) {
  function findings(draft: OrderedDraft) {
    return integrityReviewFindings(checkDraftIntegrity(draft).findings, checkStarterSections(draft, starter)?.missing ?? [])
  }

  const before = findings(current)
  const after = findings(proposed)
  const previous = new Map(before.map(finding => [finding.id, finding]))
  const next = new Set(after.map(finding => finding.id))
  const introduced = after.filter(finding => !previous.has(finding.id))
  const cleared = before.filter(finding => !next.has(finding.id))
  const changed = after.flatMap(finding => {
    const original = previous.get(finding.id)
    if (finding.kind !== "broken-reference" || original?.kind !== "broken-reference" ||
      (finding.count === original.count && finding.missing.every((target, index) => target === original.missing[index]))) return []
    return [{ before: original, after: finding }]
  })
  return { introduced, cleared, changed }
}
