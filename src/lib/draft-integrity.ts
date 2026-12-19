// SPDX-License-Identifier: AGPL-3.0-only
import type { JSONContent } from "@tiptap/core"
import { clauseOutline } from "./clause-hierarchy.ts"
import { contractParagraphs, references, targetClause, targetTitle, type ClauseId, type OrderedDraft } from "./contract.ts"

import type { StarterTemplate } from "./starter-templates.ts"

export const integrityRulesVersion = 3
export const integrityScheduleLimit = 10
export const supportedIntegrityRulesVersions = [2, integrityRulesVersion] as const
export type IntegrityRulesVersion = typeof supportedIntegrityRulesVersions[number]

export function parseIntegrityRulesVersion(value?: unknown): IntegrityRulesVersion | null {
  if (value === undefined) return integrityRulesVersion
  return supportedIntegrityRulesVersions.find(version => value === version || value === String(version)) ?? null
}

type IntegrityFinding = {
  clause: ClauseId
  heading: string
} & ({ kind: "empty-clause" } | { kind: "broken-reference"; count: number; missing: ClauseId[] } |
  { kind: "unfilled-field"; count: number; fields: string[] })

export const integrityCoverageGaps = "Coverage gaps include schedule contents and structured fields."

export function integrityClauseChecks(version: IntegrityRulesVersion) {
  return version >= 3 ? "empty bodies, unresolved internal references and unfilled drafting fields"
    : "empty bodies and unresolved internal references"
}

export function integrityCleanResult(version: IntegrityRulesVersion) {
  return version >= 3 ? "All checked clauses contain content, all internal references resolve and no drafting markers remain."
    : "All checked clauses contain content and all internal references resolve."
}

export function integritySnapshotQuery(snapshot: string, version: IntegrityRulesVersion = integrityRulesVersion) {
  const query = new URLSearchParams({ snapshot })
  if (version !== integrityRulesVersion) query.set("rules", String(version))
  return query
}

export function integrityFindingLabel(finding: IntegrityFinding) {
  if (finding.kind === "empty-clause") return "Empty clause"
  if (finding.kind === "unfilled-field") return finding.count === 1 ? "Unfilled drafting field" : finding.count + " unfilled drafting fields"
  return finding.count + " unresolved internal " + (finding.count === 1 ? "reference" : "references")
}

function unfilledFields(paragraphs: JSONContent[]) {
  const fields = new Map<string, string>()
  for (const paragraph of paragraphs) {
    // Inline objects break a marker. Text split by editor formatting remains contiguous.
    const text = paragraph.content?.map(inline => inline.type === "text" ? inline.text ?? "" : "\n").join("") ?? ""
    for (const [, value] of text.matchAll(/(?<!\[)\[\[[ \t]*([\p{L}\p{N}][\p{L}\p{N} ._,'’/()\-]{0,59})[ \t]*\]\](?!\])/gu)) {
      const field = value.trim().replace(/ +/g, " ").normalize("NFC")
      const key = field.toLowerCase()
      if (!fields.has(key)) fields.set(key, field)
    }
  }
  return [...fields.values()]
}

export function checkDraftIntegrity(draft: OrderedDraft, rulesVersion: IntegrityRulesVersion = integrityRulesVersion) {
  const findings: IntegrityFinding[] = []
  const present = new Set(draft.order)
  for (const { id: clause, number } of clauseOutline(draft).values()) {
    const body = draft.clauses[clause]
    const heading = `${number}. ${targetTitle(clause, draft.clauses)}`
    const paragraphs = contractParagraphs(body)
    const hasContent = paragraphs.some(paragraph => paragraph.content?.some(inline =>
      inline.type === "reference" || inline.type === "textVariable" || (inline.type === "text" && inline.text?.trim()),
    ))
    if (!hasContent) findings.push({ kind: "empty-clause", clause, heading })

    const missing = new Set(references(body).map(targetClause).filter(target => !present.has(target)))
    const count = missing.size
    if (count) findings.push({ kind: "broken-reference", clause, heading, count, missing: [...missing].sort() })
    if (rulesVersion >= 3) {
      const fields = unfilledFields(paragraphs)
      if (fields.length) findings.push({ kind: "unfilled-field", clause, heading, count: fields.length, fields })
    }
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
  "unfilled-field": "Unfilled drafting field",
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
  "unfilled-field": {
    severity: "action",
    consequence: "The saved wording still contains a drafting marker and the reader cannot tell what value belongs there.",
    next: "Replace the marker with the agreed value or remove it if the clause no longer needs it.",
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
  type Measurable = Extract<typeof after[number], { kind: "broken-reference" | "unfilled-field" }>
  const changed: { before: Measurable; after: Measurable }[] = []
  for (const finding of after) {
    const original = previous.get(finding.id)
    if (finding.kind === "broken-reference" && original?.kind === "broken-reference" &&
      (finding.count !== original.count || finding.missing.some((target, index) => target !== original.missing[index]))) {
      changed.push({ before: original, after: finding })
    }
    if (finding.kind === "unfilled-field" && original?.kind === "unfilled-field" &&
      (finding.count !== original.count || finding.fields.some((field, index) => field !== original.fields[index]))) {
      changed.push({ before: original, after: finding })
    }
  }
  return { introduced, cleared, changed }
}
