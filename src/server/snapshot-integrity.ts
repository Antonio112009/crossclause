// SPDX-License-Identifier: AGPL-3.0-only
import { clauseOutline } from "../lib/clause-hierarchy.ts"
import { isDeepStrictEqual } from "node:util"
import type { Pool } from "pg"
import { markdownText } from "../lib/markdown-text.ts"
import { clausesAffectedByEdits } from "../lib/clause-impact.ts"
import { noteText } from "../lib/clause-notes.ts"
import { integrityDecisionOutcomes, isIntegrityDecisionOutcome, type IntegrityDecision } from "../lib/integrity-decisions.ts"
import { unresolvedReferenceExcerpts } from "../lib/integrity-reference-evidence.ts"
import { targetTitle } from "../lib/contract.ts"
import { contractLink, type ContractLinkTarget } from "../lib/contract-links.ts"
import {
  checkDraftIntegrity, checkStarterSections, findingSeverities, integrityClauseChecks, integrityCleanResult,
  integrityCoverageGaps, integrityReviewFindings, integrityRulesVersion, integritySnapshotQuery,
  parseIntegrityRulesVersion, structuralFindingEvidence, unfilledMarkerEvidence, type IntegrityRulesVersion,
} from "../lib/draft-integrity.ts"
import { draftingBriefFields, draftingBriefFieldState, draftingBriefStateLabels } from "../lib/drafting-brief.ts"
import { governingLawName } from "../lib/governing-law.ts"
import { localReviewScope } from "../lib/review-scope.ts"
import { findStarterVersion } from "../lib/starter-templates.ts"
import { readContractSnapshot } from "./contract-snapshots.ts"
import { readContract, type ContractScope } from "./contracts.ts"
import { snapshotDraftingQuestionPrompts } from "./drafting-decisions.ts"
import { readOrganisation, validUuid, withOrganisationRead, withOrganisationWrite } from "./organisations.ts"
import { readProject } from "./projects.ts"
import { readRequiredFieldsForContract, readRequiredOutlineForContract } from "./project-templates.ts"
import { listLinkedScheduleSnapshots } from "./snapshot-schedules.ts"

async function snapshotFindings(pool: Pool, scope: ContractScope, snapshotId: string, rulesVersion: IntegrityRulesVersion) {
  const [snapshot, organisation, project] = await Promise.all([
    readContractSnapshot(pool, scope, snapshotId), readOrganisation(pool, scope), readProject(pool, scope, scope.projectId),
  ])
  if (!snapshot || !organisation || !project || organisation.role === "reader") return null
  const contract = await readContract(pool, scope, snapshot.revision)
  if (!contract) return null

  const governingLaw = governingLawName(contract.governingLaw)
  const starter = checkStarterSections(contract.draft, findStarterVersion(contract.starterId, contract.starterVersion))
  const { coveredClauses, findings } = checkDraftIntegrity(contract.draft, rulesVersion)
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
    starter, coveredClauses, rulesVersion, findings: integrityReviewFindings(findings, starter?.missing ?? []),
    questionPrompts: snapshotDraftingQuestionPrompts(contract),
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
    `, [...values, report.rulesVersion, ids])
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

  const historic = checkDraftIntegrity(before.draft, report.rulesVersion)
  const beforeOutline = clauseOutline(before.draft)
  const afterOutline = clauseOutline(after.draft)
  const previousFindings = new Map(historic.findings.map(finding => [`${finding.clause}:${finding.kind}`, finding]))
  const affected = clausesAffectedByEdits(before.draft, after.draft)
  const unchanged = new Set(undecided.flatMap(finding => {
    const earlier = previousFindings.get(finding.id)
    if (!finding.clause || !earlier || affected.has(finding.clause) ||
      beforeOutline.get(finding.clause)?.number !== afterOutline.get(finding.clause)?.number) return []
    if (finding.kind === "repeated-number" && (earlier.kind !== "repeated-number" ||
      !isDeepStrictEqual(earlier.numbering, finding.numbering) || finding.numbering.others.some(item => affected.has(item.clause)))) return []
    return [finding.id]
  }))
  const search = integritySnapshotQuery(previousSnapshot.id, report.rulesVersion)
  return earlier.closed.filter(item => unchanged.has(item.finding)).map(item => ({
    ...item, revision, href: `${report.contractHref}/checks?${search}#finding-${item.finding}`,
  }))
}

export type IntegrityAssignment = {
  id: string
  finding: string
  assigneeId: string | null
  assignee: string | null
  author: string
  recordedAt: Date
}

function listIntegrityAssignments(pool: Pool, scope: ContractScope, revision: number, rulesVersion: IntegrityRulesVersion) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<IntegrityAssignment>(`
      SELECT assignment_id AS id, finding, assignee_id AS "assigneeId", assignee_name AS assignee,
        author_name AS author, recorded_at AS "recordedAt"
      FROM crossclause.integrity_finding_assignment
      WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3 AND revision = $4 AND rules_version = $5
      ORDER BY position DESC
    `, [scope.organisationId, scope.projectId, scope.contractId, revision, rulesVersion])
    return Map.groupBy(rows, assignment => assignment.finding)
  })
}

export async function readSnapshotIntegrity(pool: Pool, scope: ContractScope, snapshotId: string, {
  requireExport = false, rulesVersion = integrityRulesVersion,
}: { requireExport?: boolean; rulesVersion?: IntegrityRulesVersion } = {}) {
  const report = await snapshotFindings(pool, scope, snapshotId, rulesVersion)
  if (!report || (requireExport && !report.canExport)) return null
  const decisions = withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<IntegrityDecision>(`
      SELECT decision_id AS id, finding, outcome, reason, author_name AS author, recorded_at AS "recordedAt"
      FROM crossclause.integrity_finding_decision
      WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3 AND revision = $4 AND rules_version = $5
      ORDER BY position DESC
    `, [scope.organisationId, scope.projectId, scope.contractId, report.snapshot.revision, report.rulesVersion])
    return Map.groupBy(rows, decision => decision.finding)
  })
  const linked = listLinkedScheduleSnapshots(pool, scope, [report.snapshot.id], { requireEdit: false }).catch(() => null)
  const requiredFields = report.canRun
    ? readRequiredFieldsForContract(pool, scope).catch(() => undefined)
    : null
  const [history, register, template, requiredOutline, assignments] = await Promise.all([
    decisions, linked, requiredFields, readRequiredOutlineForContract(pool, scope).catch(() => undefined),
    listIntegrityAssignments(pool, scope, report.snapshot.revision, report.rulesVersion),
  ])
  const { draft } = report.contract
  const findingsByClause = Map.groupBy(report.findings, finding => finding.clause)
  const outline = clauseOutline(draft)
  const sectionCoverage = [...outline.values()].filter(section => section.parent === null).map(section => {
    const clauseCount = section.end - section.start
    let findingCount = 0
    for (let position = section.start; position < section.end; position++) {
      findingCount += findingsByClause.get(draft.order[position])?.length ?? 0
    }
    return {
      clause: section.id,
      heading: `${section.number}. ${targetTitle(section.id, draft.clauses)}`,
      clauseCount, findingCount,
      summary: `Checked ${clauseCount} ${clauseCount === 1 ? "clause" : "clauses"} · ${findingCount} ${findingCount === 1 ? "finding" : "findings"}`,
    }
  })
  const requiredSections = requiredOutline && {
    name: requiredOutline.name,
    version: requiredOutline.version,
    sections: requiredOutline.sections.map(section => ({
      ...section, currentHeading: draft.order.includes(section.clause) ? targetTitle(section.clause, draft.clauses) : null,
    })),
  }
  const templateInputs = template && {
    name: template.name,
    version: template.version,
    fields: draftingBriefFields.filter(({ name }) => template.requiredFields.includes(name)).map(({ name, label }) => {
      const state = draftingBriefFieldState(report.contract.draftingBrief, name)
      return { name, label, state, status: draftingBriefStateLabels[state] }
    }),
  }
  const schedules = (register?.get(report.snapshot.id) ?? []).map(schedule => ({
    ...schedule,
    href: contractLink(`/workspace/${scope.organisationId}/projects/${scope.projectId}/contracts/${schedule.contractId}`, {
      revision: schedule.revision,
    }),
  }))
  const scheduleCoverage = {
    schedules,
    state: register === null ? "unavailable" as const : schedules.length ? "linked" as const : "none" as const,
    summary: register === null ? "The schedule register is unavailable. Reopen this report to check its coverage."
      : schedules.length ? "These schedules are linked to this snapshot. Their contents are outside this check."
      : "No schedules are linked to this snapshot.",
  }
  const previous = register && !schedules.length ? await previousDecisions(pool, scope, report, history).catch(() => []) : []
  const markerExcerpts = new Map(report.findings.flatMap(finding => finding.kind === "unfilled-field" ? [[
    finding.id, unfilledMarkerEvidence(draft.clauses[finding.clause]).map(({ marker, text }) => ({ marker, text })),
  ] as const] : []))
  const referenceExcerpts = new Map(report.findings.flatMap(finding => finding.kind === "broken-reference" ? [[
    finding.id, unresolvedReferenceExcerpts(draft.clauses[finding.clause], outline, finding.missing),
  ] as const] : []))
  const { contract: _contract, ...scopeReport } = report
  return { ...scopeReport, decisions: history, sectionCoverage, scheduleCoverage, previous, templateInputs, requiredSections, assignments, markerExcerpts, referenceExcerpts }
}

type DecisionInput = {
  id: string; snapshotId: string; finding: string; replaces: string | null; outcome: unknown; reason: unknown; rulesVersion?: IntegrityRulesVersion
}

export async function recordIntegrityDecision(pool: Pool, scope: ContractScope, input: DecisionInput) {
  const { id, snapshotId, finding, replaces, outcome } = input
  const reason = noteText(input.reason)
  const rulesVersion = parseIntegrityRulesVersion(input.rulesVersion)
  if (!rulesVersion || !reason || ![id, snapshotId].every(validUuid) || !isIntegrityDecisionOutcome(outcome) ||
    !finding || finding.length > 160 || (replaces !== null && (!validUuid(replaces) || id.toLowerCase() === replaces.toLowerCase())) ||
    (outcome === "reopened" && !replaces)) return "invalid"
  const report = await snapshotFindings(pool, scope, snapshotId, rulesVersion)
  if (!report?.canDecide || !report.findings.some(item => item.id === finding)) return "unavailable"

  const { organisationId, projectId, contractId, actorId } = scope
  const values = [organisationId, projectId, contractId, report.snapshot.revision, rulesVersion,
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

type AssignmentInput = { id: string; snapshotId: string; finding: string; replaces: string | null; assigneeId: string | null; rulesVersion?: IntegrityRulesVersion }

export async function recordIntegrityAssignment(pool: Pool, scope: ContractScope, input: AssignmentInput) {
  const { id, snapshotId, finding, replaces, assigneeId } = input
  const rulesVersion = parseIntegrityRulesVersion(input.rulesVersion)
  if (!rulesVersion || ![id, snapshotId].every(validUuid) || !finding || finding.length > 160 ||
    (replaces !== null && (!validUuid(replaces) || id.toLowerCase() === replaces.toLowerCase())) ||
    (assigneeId !== null && !validUuid(assigneeId))) return "invalid"
  const report = await snapshotFindings(pool, scope, snapshotId, rulesVersion)
  if (!report?.canDecide || !report.findings.some(item => item.id === finding)) return "unavailable"

  const { organisationId, projectId, contractId, actorId } = scope
  const values = [organisationId, projectId, contractId, report.snapshot.revision, rulesVersion,
    finding, id, replaces, assigneeId, actorId]
  return withOrganisationWrite(pool, scope, async client => {
    const assignment = await client.query(`
      INSERT INTO crossclause.integrity_finding_assignment
        (organisation_id, project_id, contract_id, revision, rules_version, finding, assignment_id, replaces_id,
         assignee_id, assignee_name, recorded_by, author_name)
      SELECT $1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7::uuid, $8::uuid,
        assignee.account_id, assignee.display_name, actor.account_id, actor.display_name
      FROM crossclause.account AS actor
      LEFT JOIN LATERAL (
        SELECT account_id, display_name FROM crossclause.discussion_colleagues($1, $2) WHERE account_id = $9::uuid
        UNION ALL
        SELECT actor.account_id, actor.display_name WHERE actor.account_id = $9::uuid
      ) AS assignee ON $9::uuid IS NOT NULL
      WHERE actor.account_id = $10 AND actor.auth_user_id = $10
        AND crossclause.can_discuss_contract($1, $2, $3) AND crossclause.project_is_active($1, $2)
        AND EXISTS (
          SELECT FROM crossclause.membership AS reviewer
          WHERE reviewer.organisation_id = $1 AND reviewer.account_id = $10 AND reviewer.revoked_at IS NULL
            AND reviewer.permission_role IN ('owner', 'reviewer')
        ) AND ($9::uuid IS NULL OR assignee.account_id IS NOT NULL)
        AND ($8::uuid IS NULL OR EXISTS (
          SELECT FROM crossclause.integrity_finding_assignment
          WHERE (organisation_id, project_id, contract_id, revision, rules_version, finding, assignment_id) = ($1, $2, $3, $4, $5, $6, $8)
        ))
      ON CONFLICT DO NOTHING
    `, values)
    if (assignment.rowCount) return "saved"

    const { rows: [prior] } = await client.query<{ exact: boolean; headMatches: boolean }>(`
      SELECT coalesce(bool_or(assignment_id = $7 AND replaces_id IS NOT DISTINCT FROM $8::uuid
        AND assignee_id IS NOT DISTINCT FROM $9::uuid AND recorded_by = $10), false) AS exact,
        (array_agg(assignment_id ORDER BY position DESC))[1] IS NOT DISTINCT FROM $8::uuid AS "headMatches"
      FROM crossclause.integrity_finding_assignment
      WHERE (organisation_id, project_id, contract_id, revision, rules_version, finding) = ($1, $2, $3, $4, $5, $6)
    `, values)
    if (prior.exact) return "saved"
    return prior.headMatches ? "unavailable" : "conflict"
  })
}

export function integrityMarkdown(report: NonNullable<Awaited<ReturnType<typeof readSnapshotIntegrity>>>, origin: string) {
  const { contractHref, snapshot, title, governingLaw, reviewScope, coveredClauses, findings, starter, decisions, sectionCoverage, scheduleCoverage, previous, templateInputs, requiredSections, assignments, markerExcerpts, referenceExcerpts } = report
  const jurisdiction = governingLaw ? markdownText(governingLaw) : "To be selected"
  const evidenceLink = (clause?: ContractLinkTarget["clause"], annotation?: Pick<ContractLinkTarget, "marker" | "missingReference">) =>
    new URL(contractLink(contractHref, { revision: snapshot.revision, clause, ...annotation }), origin).href
  return [
    "# Contract integrity report",
    "",
    "Internal review · Draft snapshot",
    "",
    "- Contract: " + markdownText(title),
    "- Snapshot: " + markdownText(snapshot.name),
    "- Snapshot ID: " + snapshot.id,
    "- Revision: [" + snapshot.revision + "](" + evidenceLink() + ")",
    "- Integrity rules version: " + report.rulesVersion,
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
    report.rulesVersion >= 3
      ? "- Checks: " + integrityClauseChecks(report.rulesVersion)
      : "- Checks: Empty clause bodies and unresolved internal references",
    starter
      ? "- Starter structure: " + markdownText(starter.title) + " · Version " + starter.version
      : "- Starter structure: Unavailable for this snapshot",
    "",
    "## Coverage by section",
    "",
    ...sectionCoverage.map(section => `- [${markdownText(section.heading)}](${evidenceLink(section.clause)}) · ${section.summary}`),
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
    ...(requiredSections ? [
      "## Required outline sections",
      "",
      "- " + markdownText(requiredSections.name) + " · Version " + requiredSections.version,
      "",
      ...requiredSections.sections.map(section => {
        const original = section.number + ". " + markdownText(section.heading)
        if (section.currentHeading === null) return "- " + original + " · Missing"
        const renamed = section.currentHeading === section.heading ? "" : " · Now " + markdownText(section.currentHeading)
        return "- [" + original + "](" + evidenceLink(section.clause) + ") · Present" + renamed
      }),
      "",
    ] : requiredSections === undefined ? ["Required outline sections are unavailable. Reopen this report to check.", ""] : []),
    "## Findings and evidence",
    "",
    ...(findings.length ? findings.flatMap(finding => {
      const evidence = structuralFindingEvidence(finding.kind)
      return [
        finding.clause
          ? "- " + finding.label + " · [" + markdownText(finding.heading) + "](" + evidenceLink(finding.clause) + ")"
          : "- " + finding.label + " · " + markdownText(finding.heading) + " · [Saved revision](" + evidenceLink() + ")",
        "  - " + findingSeverities[finding.severity] + " · " + finding.consequence,
        ...(finding.kind === "broken-reference" ? (referenceExcerpts.get(finding.id) ?? []).map(({ missingReference, before, label, after }) =>
          `  - Referring passage · ${markdownText(before)}**${markdownText(label)}**${markdownText(after)} · [Saved reference](${evidenceLink(finding.clause, { missingReference })})`
        ) : []),
        ...(finding.kind === "unfilled-field" ? [
          "  - Unfilled fields: " + finding.fields.map(markdownText).join(", "),
          ...(markerExcerpts.get(finding.id) ?? []).map(({ marker, text }) =>
            `    - [${markdownText(text)}](${evidenceLink(finding.clause, { marker })})`),
      ] : []),
      ...(finding.kind === "repeated-number" ? ["  - Other headings using " + finding.numbering.number + ":",
        ...finding.numbering.others.map(item => `    - [${markdownText(item.heading)}](${evidenceLink(item.clause)})`)] : []),
      "  - " + finding.next,
      "  - Evidence checked · " + evidence.checked,
      "  - What the check establishes · " + evidence.established,
      "  - For the reviewer · " + evidence.reviewerJudgement,
      ]
    }) : [integrityCleanResult(report.rulesVersion)]),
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
    ...(assignments.size ? ["## Finding assignments", "", ...findings.flatMap(finding =>
      (assignments.get(finding.id) ?? []).map(assignment => "- " + markdownText(finding.heading) + " · " +
        (assignment.assignee === null ? "Assignment cleared" : "Assigned to " + markdownText(assignment.assignee)) +
        " · " + markdownText(assignment.author) + " · " + assignment.recordedAt.toISOString())), ""] : []),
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
