// SPDX-License-Identifier: AGPL-3.0-only
import type { JSONContent } from "@tiptap/core"
import type { Node as ProseMirrorNode } from "@tiptap/pm/model"
import { clauseOutline, type ClauseOutline } from "./clause-hierarchy.ts"
import { contractParagraphs, references, targetClause, targetTitle, type ClauseId, type OrderedDraft } from "./contract.ts"

import type { StarterTemplate } from "./starter-templates.ts"

export const integrityRulesVersion = 4
export const integrityScheduleLimit = 10
export const supportedIntegrityRulesVersions = [2, 3, integrityRulesVersion] as const
export type IntegrityRulesVersion = typeof supportedIntegrityRulesVersions[number]

export function parseIntegrityRulesVersion(value?: unknown): IntegrityRulesVersion | null {
  if (value === undefined) return integrityRulesVersion
  return supportedIntegrityRulesVersions.find(version => value === version || value === String(version)) ?? null
}

export type RepeatedClauseNumber = { number: string; others: { clause: ClauseId; heading: string }[] }

type IntegrityFinding = {
  clause: ClauseId
  heading: string
} & ({ kind: "empty-clause" } | { kind: "broken-reference"; count: number; missing: ClauseId[] } |
  { kind: "unfilled-field"; count: number; fields: string[] } |
  { kind: "repeated-number"; count: number; numbering: RepeatedClauseNumber })

export const integrityCoverageGaps = "Coverage gaps include schedule contents and structured fields."

export function integrityClauseChecks(version: IntegrityRulesVersion) {
  if (version >= 4) return "empty bodies, unresolved internal references, unfilled drafting fields and repeated clause numbers"
  return version >= 3 ? "empty bodies, unresolved internal references and unfilled drafting fields"
    : "empty bodies and unresolved internal references"
}

export function integrityCleanResult(version: IntegrityRulesVersion) {
  if (version >= 4) return "All checked clauses contain content, internal references resolve and no drafting markers or repeated clause numbers were found."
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
  if (finding.kind === "repeated-number") return `Repeated clause number ${finding.numbering.number}`
  if (finding.kind === "unfilled-field") return finding.count === 1 ? "Unfilled drafting field" : finding.count + " unfilled drafting fields"
  return finding.count + " unresolved internal " + (finding.count === 1 ? "reference" : "references")
}

// Saved results keep the finding ID and its English label. The label carries the count or the repeated number.
export function integrityFindingMessage({ id, label }: { id: string; label: string }) {
  const kind = id.startsWith("missing:") ? "missing-section" : id.slice(id.lastIndexOf(":") + 1) as FindingCategory
  const number = /\d+(?:\.\d+)*/.exec(label)?.[0] ?? "1"
  return { kind, count: Number.parseInt(number, 10), number }
}

export type UnfilledMarker = { name: string; text: string; paragraphIndex: number; offset: number }

function firstUnfilledMarkers(paragraphs: JSONContent[]) {
  const fields = new Map<string, UnfilledMarker>()
  for (const [paragraphIndex, paragraph] of paragraphs.entries()) {
    // Inline objects break a marker. Text split by editor formatting remains contiguous.
    const text = paragraph.content?.map(inline => inline.type === "text" ? inline.text ?? "" : "\n").join("") ?? ""
    for (const match of text.matchAll(/(?<!\[)\[\[[ \t]*([\p{L}\p{N}][\p{L}\p{N} ._,'’/()\-]{0,59})[ \t]*\]\](?!\])/gu)) {
      const [text, value] = match
      const name = value.trim().replace(/ +/g, " ").normalize("NFC")
      const key = name.toLowerCase()
      if (!fields.has(key)) fields.set(key, { name, text, paragraphIndex, offset: match.index })
    }
  }
  return [...fields.values()]
}

export function unfilledMarkerEvidence(content: JSONContent) {
  return firstUnfilledMarkers(contractParagraphs(content)).map((item, index) => ({ ...item, marker: index + 1 }))
}

export function unfilledMarkerRange(clause: ProseMirrorNode, marker: UnfilledMarker) {
  let paragraphIndex = 0
  let range: { from: number; to: number } | undefined
  clause.descendants((node, position) => {
    if (range) return false
    if (node.type.name !== "paragraph") return
    if (paragraphIndex++ === marker.paragraphIndex) {
      const end = marker.offset + marker.text.length
      if (end <= node.content.size && node.textBetween(marker.offset, end, undefined, "\n") === marker.text) {
        range = { from: position + 1 + marker.offset, to: position + 1 + end }
      }
    }
    return false
  })
  return range
}

function explicitHeadingNumber(heading: string) {
  const named = /^(?:clause|пункт)\s+([1-9]\d*(?:\.[1-9]\d*)*)[.):]?(?=\s|$)/iu.exec(heading)
  const punctuated = /^([1-9]\d*(?:\.[1-9]\d*)*)[.):](?=\s|$)/u.exec(heading)
  const dotted = /^([1-9]\d*(?:\.[1-9]\d*)+)(?=\s|$)/u.exec(heading)
  return (named ?? punctuated ?? dotted)?.[1]
}

function repeatedHeadingNumbers(draft: OrderedDraft, outline: ClauseOutline) {
  const generated = new Map(Array.from(outline.values(), entry => [String(entry.number), entry.id]))
  const entered = new Map<string, ClauseId[]>()
  for (const { id } of outline.values()) {
    const number = explicitHeadingNumber(targetTitle(id, draft.clauses))
    if (!number) continue
    const group = entered.get(number)
    if (group) group.push(id)
    else entered.set(number, [id])
  }
  const repeated = new Map<ClauseId, RepeatedClauseNumber>()
  for (const [number, clauses] of entered) {
    const automatic = generated.get(number)
    const matching = new Set(clauses)
    if (automatic) matching.add(automatic)
    if (matching.size < 2) continue
    const first = clauses.find(clause => clause !== automatic)!
    matching.delete(first)
    const others = Array.from(matching, clause => ({ clause, heading: `${outline.get(clause)!.number}. ${targetTitle(clause, draft.clauses)}` }))
    repeated.set(first, { number, others })
  }
  return repeated
}

export function checkDraftIntegrity(draft: OrderedDraft, rulesVersion: IntegrityRulesVersion = integrityRulesVersion) {
  const findings: IntegrityFinding[] = []
  const present = new Set(draft.order)
  const outline = clauseOutline(draft)
  const numbered = rulesVersion >= 4 ? repeatedHeadingNumbers(draft, outline) : undefined
  for (const { id: clause, number } of outline.values()) {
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
      const fields = firstUnfilledMarkers(paragraphs).map(marker => marker.name)
      if (fields.length) findings.push({ kind: "unfilled-field", clause, heading, count: fields.length, fields })
    }
    const numbering = numbered?.get(clause)
    if (numbering) findings.push({ kind: "repeated-number", clause, heading, count: numbering.others.length, numbering })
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
  "repeated-number": "Repeated clause number",
} as const

export const findingSeverities = {
  action: "Action required",
  review: "Needs review",
} as const

type FindingCategory = keyof typeof findingCategories

const evidenceByCategory: Record<FindingCategory, { checked: string; established: string; reviewerJudgement: string }> = {
  "broken-reference": {
    checked: "Explicit internal references and their destinations in this revision.",
    established: "The referenced destination is absent.",
    reviewerJudgement: "Identify the clause the parties intended to refer to.",
  },
  "empty-clause": {
    checked: "Text, drafting fields and internal references in the saved clause body.",
    established: "The clause body has none of the checked content.",
    reviewerJudgement: "Decide whether the heading needs wording or can be removed.",
  },
  "missing-section": {
    checked: "The saved headings compared with the recorded starter version.",
    established: "The starter heading is absent from the draft.",
    reviewerJudgement: "Check whether the draft covers the same subject elsewhere.",
  },
  "unfilled-field": {
    checked: "Explicit drafting markers in the saved clause body.",
    established: "A drafting marker remains in the clause.",
    reviewerJudgement: "Confirm the agreed value or whether the field is needed.",
  },
  "repeated-number": {
    checked: "Typed heading labels and generated clause numbers in this revision.",
    established: "The same number appears against more than one clause.",
    reviewerJudgement: "Confirm which heading each affected reference is meant to identify.",
  },
}

export function structuralFindingEvidence(kind: FindingCategory) {
  return evidenceByCategory[kind]
}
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
  "repeated-number": {
    severity: "review",
    consequence: "More than one heading claims the same clause number. A reader may follow the wrong heading.",
    next: "Remove the pasted number or revise the headings so each number identifies one clause.",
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
  type Measurable = Extract<typeof after[number], { kind: "broken-reference" | "unfilled-field" | "repeated-number" }>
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
    if (finding.kind === "repeated-number" && original?.kind === "repeated-number" &&
      (finding.numbering.number !== original.numbering.number || finding.count !== original.count ||
        finding.numbering.others.some((item, index) => {
          const before = original.numbering.others[index]
          return item.clause !== before.clause || item.heading !== before.heading
        }))) changed.push({ before: original, after: finding })
  }
  return { introduced, cleared, changed }
}
