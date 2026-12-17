// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { contractLink } from "../lib/contract-links.ts"
import { checkDraftIntegrity, checkStarterSections, integrityCoverageGaps, findingSeverities, integrityReviewFindings, integrityRulesVersion } from "../lib/draft-integrity.ts"
import { governingLawName } from "../lib/governing-law.ts"
import { findStarterVersion } from "../lib/starter-templates.ts"
import { readContractSnapshot } from "./contract-snapshots.ts"
import { readContract, type ContractScope } from "./contracts.ts"

export async function readSnapshotIntegrity(pool: Pool, scope: ContractScope, snapshotId: string) {
  const snapshot = await readContractSnapshot(pool, scope, snapshotId)
  if (!snapshot) return null
  const contract = await readContract(pool, scope, snapshot.revision)
  if (!contract?.canExport) return null

  const governingLaw = governingLawName(contract.governingLaw)
  const starter = checkStarterSections(contract.draft, findStarterVersion(contract.starterId, contract.starterVersion))
  const { coveredClauses, findings } = checkDraftIntegrity(contract.draft)
  return {
    contractHref: "/workspace/" + scope.organisationId + "/projects/" + scope.projectId + "/contracts/" + scope.contractId,
    snapshot,
    title: contract.title,
    governingLaw,
    reviewScope: {
      checks: "Contract structure",
      legalPack: "Unavailable",
      nextInput: governingLaw
        ? "Confirm the intended execution date and assessment date for legal review."
        : "Choose the governing law and confirm the intended execution date and assessment date for legal review.",
    },
    starter, coveredClauses, findings: integrityReviewFindings(findings, starter?.missing ?? []),
  }
}

function markdownText(value: string) {
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/[\\<>\[\]()*_~|&:`]/g, "\\$&")
}

export function integrityMarkdown(report: NonNullable<Awaited<ReturnType<typeof readSnapshotIntegrity>>>, origin: string) {
  const { contractHref, snapshot, title, governingLaw, reviewScope, coveredClauses, findings, starter } = report
  const jurisdiction = governingLaw ? markdownText(governingLaw) : "To be selected"
  const evidenceLink = (clause?: typeof findings[number]["clause"]) =>
    new URL(contractLink(contractHref, { revision: snapshot.revision, clause }), origin).href
  return [
    "# Contract integrity report",
    "",
    "Internal review · Draft snapshot",
    "",
    "- Contract: " + markdownText(title),
    "- Snapshot: " + markdownText(snapshot.name),
    "- Snapshot ID: " + snapshot.id,
    "- Revision: [" + snapshot.revision + "](" + evidenceLink() + ")",
    "- Integrity rules version: " + integrityRulesVersion,
    "",
    "## Review scope",
    "",
    "- Governing law: " + jurisdiction,
    "- Review scope: " + reviewScope.checks,
    "- Legal pack: " + reviewScope.legalPack,
    "",
    reviewScope.nextInput,
    "",
    "## Checks performed",
    "",
    "- Clauses checked: " + coveredClauses,
    "- Checks: Empty clause bodies and unresolved internal references",
    starter
      ? "- Starter structure: " + markdownText(starter.title) + " · Version " + starter.version
      : "- Starter structure: Unavailable for this snapshot",
    "",
    "## Findings and evidence",
    "",
    ...(findings.length ? findings.flatMap(finding => [
      finding.clause
        ? "- " + finding.label + " · [" + markdownText(finding.heading) + "](" + evidenceLink(finding.clause) + ")"
        : "- " + finding.label + " · " + markdownText(finding.heading) + " · [Saved revision](" + evidenceLink() + ")",
      "  - " + findingSeverities[finding.severity] + " · " + finding.consequence,
      "  - " + finding.next,
    ]) : ["All checked clauses contain content and all internal references resolve."]),
    "",
    "## Decisions",
    "",
    "Decision tracking is unavailable for these checks.",
    "",
    "## Coverage gaps",
    "",
    integrityCoverageGaps,
    "",
  ].join("\n")
}
