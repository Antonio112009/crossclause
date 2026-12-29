// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { clauseOutline } from "../lib/clause-hierarchy.ts"
import { excerpt, targetTitle, type ClauseId } from "../lib/contract.ts"
import { contractLink, proposalHistoryLink } from "../lib/contract-links.ts"
import type { RationaleOutcome, RationaleSource } from "../lib/clause-rationale.ts"
import { markdownText } from "../lib/markdown-text.ts"
import { readContractSnapshot } from "./contract-snapshots.ts"
import { readContract, type ContractScope } from "./contracts.ts"
import { withOrganisationRead } from "./organisations.ts"

type ReportEntry = {
  clause: ClauseId; revision: number; outcome: Exclude<RationaleOutcome, "superseded">; reason: string
  sources: RationaleSource[]; author: string; recordedAt: Date; proposalNumber: number | null; proposalRevision: number | null
}

const outcomes = {
  change: "Clause changed",
  keep: "Wording kept",
  declined: "Recommendation declined",
} satisfies Record<ReportEntry["outcome"], string>

export async function readRationaleReport(pool: Pool, scope: ContractScope, snapshotId: string) {
  const snapshot = await readContractSnapshot(pool, scope, snapshotId)
  if (!snapshot) return null
  const contract = await readContract(pool, scope, snapshot.revision)
  if (!contract?.canExport) return null
  const { rows } = await withOrganisationRead(pool, scope, client => client.query<ReportEntry>(`
    SELECT entry.clause_id AS clause, entry.revision, entry.outcome, entry.reason, entry.sources, entry.author_name AS author,
      entry.recorded_at AS "recordedAt", origin.proposal_number AS "proposalNumber", origin.base_revision AS "proposalRevision"
    FROM crossclause.clause_rationale AS entry
    LEFT JOIN crossclause.clause_proposal_rationale AS origin
        ON (origin.organisation_id, origin.project_id, origin.contract_id, origin.rationale_id)
          = (entry.organisation_id, entry.project_id, entry.contract_id, entry.entry_id)
    WHERE (entry.organisation_id, entry.project_id, entry.contract_id) = ($1, $2, $3)
      AND (origin.reviewed_revision IS NULL OR origin.reviewed_revision <= $4)
      AND entry.revision <= $4 AND entry.clause_id = ANY ($5::text[])
      AND crossclause.has_project_editor_grant(entry.organisation_id, entry.project_id)
      AND entry.outcome <> 'superseded'
      AND NOT EXISTS (
        SELECT FROM crossclause.clause_rationale AS replacement
        WHERE (replacement.organisation_id, replacement.project_id, replacement.contract_id, replacement.replaces_id)
          = (entry.organisation_id, entry.project_id, entry.contract_id, entry.entry_id)
      )
    ORDER BY entry.recorded_at DESC, entry.entry_id DESC
  `, [scope.organisationId, scope.projectId, scope.contractId, snapshot.revision, contract.draft.order]))
  return { scope, snapshot, contract, entries: Map.groupBy(rows, entry => entry.clause) }
}

export function rationaleMarkdown(report: NonNullable<Awaited<ReturnType<typeof readRationaleReport>>>, origin: string) {
  const { scope, snapshot, contract, entries } = report
  const { draft, title } = contract
  const outline = clauseOutline(draft)
  const href = `/workspace/${scope.organisationId}/projects/${scope.projectId}/contracts/${scope.contractId}`
  const exactClause = (clause: ClauseId, revision: number) => new URL(contractLink(href, { clause, revision }), origin).href
  return [
    "# Clause rationale report",
    "",
    "Internal review only",
    "",
    "- Contract: " + markdownText(title),
    "- Snapshot: " + markdownText(snapshot.name),
    "- Revision: " + snapshot.revision,
    "",
    ...draft.order.flatMap(clause => {
      const current = entries.get(clause) ?? []
      return [
        "## Clause " + outline.get(clause)?.number + " · " + markdownText(targetTitle(clause, draft.clauses)),
        "",
        "[Open saved clause](" + exactClause(clause, snapshot.revision) + ")",
        "",
        "Wording: " + markdownText(excerpt(draft.clauses[clause], outline) || "This clause has no text."),
        "",
        ...current.flatMap(({ outcome, reason, sources, revision, author, recordedAt, proposalNumber, proposalRevision }) => [
          "### " + outcomes[outcome],
          "",
          "Reason: " + markdownText(reason),
          "",
          markdownText(author) + " · " + recordedAt.toISOString() + " · [Revision " + revision + "](" + exactClause(clause, revision) + ")",
          "",
          ...(proposalNumber && proposalRevision ? ["[Proposal " + proposalNumber + "](" +
            new URL(proposalHistoryLink(href, clause, proposalRevision, proposalNumber), origin).href + ")", ""] : []),
          ...(sources.length ? sources.map(({ reference, note }) =>
            "- " + markdownText(reference) + (note ? " · " + markdownText(note) : "")) : ["Judgement"]),
          "",
        ]),
        ...(current.length ? [] : ["No current rationale recorded.", ""]),
      ]
    }),
  ].join("\n")
}
