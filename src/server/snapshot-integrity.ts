// SPDX-License-Identifier: AGPL-3.0-only
import { isDeepStrictEqual } from "node:util"
import type { Pool } from "pg"
import { clausesAffectedByEdits } from "../lib/clause-impact.ts"
import { noteText } from "../lib/clause-notes.ts"
import { integrityDecisionOutcomes, isIntegrityDecisionOutcome, type IntegrityDecision } from "../lib/integrity-decisions.ts"
import { contractLink } from "../lib/contract-links.ts"
import { checkDraftIntegrity, checkStarterSections, integrityCoverageGaps, findingSeverities, integrityReviewFindings, integrityRulesVersion } from "../lib/draft-integrity.ts"
import { contractDraftingQuestions, draftingQuestions } from "../lib/drafting-questions.ts"
import { draftingBriefFields, draftingBriefFieldState, draftingBriefStateLabels } from "../lib/drafting-brief.ts"
import { governingLawName } from "../lib/governing-law.ts"
import { localReviewScope } from "../lib/review-scope.ts"
import { findStarterVersion } from "../lib/starter-templates.ts"
import { readContractSnapshot } from "./contract-snapshots.ts"
import { readContract, type ContractScope } from "./contracts.ts"
import { readOrganisation, validUuid, withOrganisationRead, withOrganisationWrite } from "./organisations.ts"
import { readProject } from "./projects.ts"
import { readRequiredFieldsForContract } from "./project-templates.ts"
import { listLinkedScheduleSnapshots } from "./snapshot-schedules.ts"

async function snapshotFindings(pool: Pool, scope: ContractScope, snapshotId: string) {
  const [snapshot, organisation, project] = await Promise.all([
    readContractSnapshot(pool, scope, snapshotId), readOrganisation(pool, scope), readProject(pool, scope, scope.projectId),
  ])
  if (!snapshot || !organisation || !project || organisation.role === "reader") return null
  const contract = await readContract(pool, scope, snapshot.revision)
  if (!contract) return null

  const governingLaw = governingLawName(contract.governingLaw)
  const starter = checkStarterSections(contract.draft, findStarterVersion(contract.starterId, contract.starterVersion))
  const { coveredClauses, findings } = checkDraftIntegrity(contract.draft)
  return {
    contractHref: "/workspace/" + scope.organisationId + "/projects/" + scope.projectId + "/contracts/" + scope.contractId,
    snapshot,
    contract,
    title: contract.title,
    canRun: contract.canEdit,
    canExport: contract.canExport,
    canDecide: !project.archivedAt && (organisation.role === "owner" || organisation.role === "reviewer"),
    governingLaw,
    reviewScope: localReviewScope(governingLaw, contract.reviewDates),
    starter, coveredClauses, findings: integrityReviewFindings(findings, starter?.missing ?? []),
    questionPrompts: contract.canEdit ? draftingQuestions(
      contractDraftingQuestions(contract.starterId, contract.starterVersion, contract.draftingBrief.paymentTiming), contract.draft, contract.draft.order[0]) : null,
  }
}

type SnapshotFindings = NonNullable<Awaited<ReturnType<typeof snapshotFindings>>>

type PreviousDecision = {
  finding: string
  outcome: IntegrityDecision["outcome"]
  reason: string
  author: string
  revision: number
  href: string
}

async function previousDecisions(pool: Pool, scope: ContractScope, report: SnapshotFindings,
  history: ReadonlyMap<string, IntegrityDecision[]>) {
  const revision = report.snapshot.revision - 1
  const undecided = report.findings.filter(finding => finding.clause && !history.has(finding.id))
  if (revision < 1 || !undecided.length) return []

  const ids = undecided.map(finding => finding.id)
  const earlier = await withOrganisationRead(pool, scope, async client => {
    const values = [scope.organisationId, scope.projectId, scope.contractId, revision]
    const { rows: decisions } = await client.query<Omit<PreviousDecision, "revision" | "href">>(`
      SELECT DISTINCT ON (finding) finding, outcome, reason, author_name AS author
      FROM crossclause.integrity_finding_decision
      WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3 AND revision = $4
        AND rules_version = $5 AND finding = ANY ($6::text[])
      ORDER BY finding, position DESC
    `, [...values, integrityRulesVersion, ids])
    const closed = decisions.filter(item => item.outcome === "dismissed" || item.outcome === "risk-accepted")
    if (!closed.length) return null
    const { rows } = await client.query<{ id: string; revision: number }>(`
      SELECT snapshot_id AS id, revision FROM crossclause.contract_snapshot
      WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3 AND revision IN ($4::integer, $4::integer + 1)
      ORDER BY named_at, snapshot_id
    `, values)
    return { closed, snapshots: rows }
  })
  const previousSnapshot = earlier?.snapshots.find(snapshot => snapshot.revision === revision)
  if (!earlier || !previousSnapshot) return []

  const [before, schedules] = await Promise.all([
    readContract(pool, scope, revision),
    listLinkedScheduleSnapshots(pool, scope, earlier.snapshots.map(snapshot => snapshot.id), { requireEdit: false }),
  ])
  const after = report.contract
  if (!before || schedules.size || !isDeepStrictEqual(before.governingLaw, after.governingLaw) ||
    !isDeepStrictEqual(before.reviewDates, after.reviewDates) || !isDeepStrictEqual(before.draftingBrief, after.draftingBrief)) return []

  const historic = checkDraftIntegrity(before.draft)
  const previousFindingIds = new Set(historic.findings.map(finding => `${finding.clause}:${finding.kind}`))
  const affected = clausesAffectedByEdits(before.draft, after.draft)
  const unchanged = new Set(undecided.flatMap(finding => finding.clause && !affected.has(finding.clause) &&
    previousFindingIds.has(finding.id) && before.draft.order.indexOf(finding.clause) === after.draft.order.indexOf(finding.clause) ? [finding.id] : []))
  const search = new URLSearchParams({ snapshot: previousSnapshot.id })
  return earlier.closed.filter(item => unchanged.has(item.finding)).map(item => ({
    ...item, revision, href: `${report.contractHref}/checks?${search}#finding-${item.finding}`,
  }))
}

export async function readSnapshotIntegrity(pool: Pool, scope: ContractScope, snapshotId: string, { requireExport = false } = {}) {
  const report = await snapshotFindings(pool, scope, snapshotId)
  if (!report || (requireExport && !report.canExport)) return null
  const decisions = withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<IntegrityDecision>(`
      SELECT decision_id AS id, finding, outcome, reason, author_name AS author, recorded_at AS "recordedAt"
      FROM crossclause.integrity_finding_decision
      WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3 AND revision = $4 AND rules_version = $5
      ORDER BY position DESC
    `, [scope.organisationId, scope.projectId, scope.contractId, report.snapshot.revision, integrityRulesVersion])
    return Map.groupBy(rows, decision => decision.finding)
  })
  const linked = listLinkedScheduleSnapshots(pool, scope, [report.snapshot.id], { requireEdit: false }).catch(() => null)
  const requiredFields = report.canRun
    ? readRequiredFieldsForContract(pool, scope).catch(() => undefined)
    : null
  const [history, register, template] = await Promise.all([decisions, linked, requiredFields])
  const templateInputs = template && {
    name: template.name,
    version: template.version,
    fields: draftingBriefFields.filter(({ name }) => template.requiredFields.includes(name)).map(({ name, label }) => ({
      name, label, status: draftingBriefStateLabels[draftingBriefFieldState(report.contract.draftingBrief, name)],
    })),
  }
  const schedules = (register?.get(report.snapshot.id) ?? []).map(schedule => ({
    ...schedule,
    href: contractLink(`/workspace/${scope.organisationId}/projects/${scope.projectId}/contracts/${schedule.contractId}`, {
      revision: schedule.revision,
    }),
  }))
  const scheduleCoverage = {
    schedules,
    summary: register === null ? "The schedule register is unavailable. Reopen this report to check its coverage."
      : schedules.length ? "These schedules are linked to this snapshot. Their contents are outside this check."
      : "No schedules are linked to this snapshot.",
  }
  const previous = register && !schedules.length ? await previousDecisions(pool, scope, report, history).catch(() => []) : []
  const { contract: _contract, ...scopeReport } = report
  return { ...scopeReport, decisions: history, scheduleCoverage, previous, templateInputs }
}

type DecisionInput = {
  id: string; snapshotId: string; finding: string; replaces: string | null; outcome: unknown; reason: unknown
}

export async function recordIntegrityDecision(pool: Pool, scope: ContractScope, input: DecisionInput) {
  const { id, snapshotId, finding, replaces, outcome } = input
  const reason = noteText(input.reason)
  if (!reason || ![id, snapshotId].every(validUuid) || !isIntegrityDecisionOutcome(outcome) ||
    !finding || finding.length > 160 || (replaces !== null && (!validUuid(replaces) || id.toLowerCase() === replaces.toLowerCase())) ||
    (outcome === "reopened" && !replaces)) return "invalid"
  const report = await snapshotFindings(pool, scope, snapshotId)
  if (!report?.canDecide || !report.findings.some(item => item.id === finding)) return "unavailable"

  const { organisationId, projectId, contractId, actorId } = scope
  const values = [organisationId, projectId, contractId, report.snapshot.revision, integrityRulesVersion,
    finding, id, replaces, outcome, reason, actorId]
  return withOrganisationWrite(pool, scope, async client => {
    const decision = await client.query(`
      INSERT INTO crossclause.integrity_finding_decision
        (organisation_id, project_id, contract_id, revision, rules_version, finding, decision_id, replaces_id,
         outcome, reason, recorded_by, author_name)
      SELECT $1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7::uuid, $8::uuid, $9, $10, actor.account_id, actor.display_name
      FROM crossclause.account AS actor WHERE actor.account_id = $11 AND actor.auth_user_id = $11
        AND crossclause.can_discuss_contract($1, $2, $3) AND crossclause.project_is_active($1, $2)
        AND EXISTS (
          SELECT FROM crossclause.membership AS reviewer
          WHERE reviewer.organisation_id = $1 AND reviewer.account_id = $11 AND reviewer.revoked_at IS NULL
            AND reviewer.permission_role IN ('owner', 'reviewer')
        ) AND ($8::uuid IS NULL OR EXISTS (
          SELECT FROM crossclause.integrity_finding_decision
          WHERE (organisation_id, project_id, contract_id, revision, rules_version, finding, decision_id) = ($1, $2, $3, $4, $5, $6, $8)
        ))
      ON CONFLICT DO NOTHING
    `, values)
    if (decision.rowCount) return "saved"

    const prior = await client.query(`
      SELECT FROM crossclause.integrity_finding_decision
      WHERE (organisation_id, project_id, contract_id, revision, rules_version, finding, decision_id) = ($1, $2, $3, $4, $5, $6, $7)
        AND replaces_id IS NOT DISTINCT FROM $8::uuid AND outcome = $9 AND reason = $10 AND recorded_by = $11
    `, values)
    return prior.rowCount ? "saved" : "conflict"
  })
}

function markdownText(value: string) {
  return value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/[\\<>\[\]()*_~|&:`]/g, "\\$&")
}

export function integrityMarkdown(report: NonNullable<Awaited<ReturnType<typeof readSnapshotIntegrity>>>, origin: string) {
  const { contractHref, snapshot, title, governingLaw, reviewScope, coveredClauses, findings, starter, decisions, scheduleCoverage, previous, templateInputs } = report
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
    "- Intended execution date: " + (reviewScope.execution ?? "To be supplied"),
    "- Assessment date: " + (reviewScope.assessment ?? "To be supplied"),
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
    ...(templateInputs ? [
      "## Required drafting inputs",
      "",
      "- " + markdownText(templateInputs.name) + " · Version " + templateInputs.version,
      "",
      ...(templateInputs.fields.length ? templateInputs.fields.map(field => "- " + field.label + " · " + field.status)
        : ["This template version has no required drafting inputs."]),
      "",
    ] : templateInputs === undefined ? ["Required drafting inputs are unavailable. Reopen this report to check.", ""] : []),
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
    ...(decisions.size ? findings.flatMap(finding => (decisions.get(finding.id) ?? []).map(decision =>
      "- " + markdownText(finding.heading) + " · " + integrityDecisionOutcomes[decision.outcome] +
      " · " + markdownText(decision.author) + " · " + decision.recordedAt.toISOString() + " · " + markdownText(decision.reason)))
      : ["No decisions have been recorded for this revision and rule version."]),
    "",
    ...(previous.length ? ["## Earlier decisions on unchanged findings", "", ...previous.map(item =>
      "- " + integrityDecisionOutcomes[item.outcome] + " · " + markdownText(item.author) + " · " +
      "[Revision " + item.revision + "](" + new URL(item.href, origin).href + ") · " + markdownText(item.reason)), ""] : []),
    "## Coverage gaps",
    "",
    integrityCoverageGaps,
    "",
    scheduleCoverage.summary,
    ...scheduleCoverage.schedules.map(schedule => "- [" + markdownText(schedule.title) + " · " +
      markdownText(schedule.name) + " · Revision " + schedule.revision + "](" + new URL(schedule.href, origin).href + ")"),
    "",
  ].join("\n")
}
