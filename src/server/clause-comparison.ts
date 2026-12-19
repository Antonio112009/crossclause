// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { clauseOutline } from "../lib/clause-hierarchy.ts"
import { isClauseId, readDraft, targetTitle, type ClauseId } from "../lib/contract.ts"
import { contractRevisionNumber } from "../lib/contract-links.ts"
import { governingLawName, parseGoverningLaw } from "../lib/governing-law.ts"
import type { WorkspaceSearchApproval } from "../lib/workspace-search.ts"
import { validUuid, withOrganisationRead, type OrganisationScope } from "./organisations.ts"

type ClauseSource = { projectId: string; contractId: string; revision: number; clause: ClauseId }
type SourceRow = {
  position: number; project: string; title: string; draft: unknown
  lawCode: string | null; lawCustomName: string | null; approval: WorkspaceSearchApproval | null
}

export function parseClauseSource(value: unknown): ClauseSource | null {
  if (typeof value !== "string" || value.length > 130) return null
  const parts = value.split("/")
  if (parts.length !== 4) return null
  const [projectId, contractId, savedRevision, clause] = parts
  const revision = contractRevisionNumber(savedRevision)
  if (!validUuid(projectId) || !validUuid(contractId) || !revision || !isClauseId(clause)) return null
  return { projectId: projectId.toLowerCase(), contractId: contractId.toLowerCase(), revision, clause }
}

export function readClauseComparison(pool: Pool, scope: OrganisationScope, sources: readonly [ClauseSource, ClauseSource]) {
  const [left, right] = sources
  if (left.projectId === right.projectId && left.contractId === right.contractId && left.revision === right.revision &&
    left.clause === right.clause) return Promise.resolve(null)
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<SourceRow>(`
      SELECT selected.position, project.name AS project, contract.title, revision.draft,
        revision.governing_law_code AS "lawCode", revision.governing_law_custom_name AS "lawCustomName",
        CASE WHEN crossclause.can_discuss_contract($1, selected.project_id, selected.contract_id) THEN
          coalesce(decision.outcome, CASE WHEN request.revision IS NULL THEN 'unsubmitted' ELSE 'pending' END)
        END AS approval
      FROM (VALUES (0, $2::uuid, $3::uuid, $4::integer), (1, $5::uuid, $6::uuid, $7::integer))
        AS selected(position, project_id, contract_id, revision)
      JOIN crossclause.project AS project ON project.organisation_id = $1 AND project.project_id = selected.project_id
      JOIN crossclause.contract AS contract ON
        (contract.organisation_id, contract.project_id, contract.contract_id) = ($1, selected.project_id, selected.contract_id)
      JOIN crossclause.contract_revision AS revision ON
        (revision.organisation_id, revision.project_id, revision.contract_id, revision.revision) =
        ($1, selected.project_id, selected.contract_id, selected.revision)
      LEFT JOIN crossclause.snapshot_review_request AS request ON
        (request.organisation_id, request.project_id, request.contract_id, request.revision) =
        (revision.organisation_id, revision.project_id, revision.contract_id, revision.revision)
      LEFT JOIN crossclause.snapshot_review_return AS decision ON
        (decision.organisation_id, decision.project_id, decision.contract_id, decision.revision) =
        (request.organisation_id, request.project_id, request.contract_id, request.revision)
      WHERE project.archived_at IS NULL ORDER BY selected.position
    `, [scope.organisationId, left.projectId, left.contractId, left.revision, right.projectId, right.contractId, right.revision])
    if (rows.length !== 2) return null
    const passages = rows.map(row => {
      const source = sources[row.position]
      const draft = readDraft(JSON.stringify(row.draft))
      const order = clauseOutline(draft)
      const entry = order.get(source.clause)
      if (!entry) return null
      return { ...source, project: row.project, contract: row.title, heading: `${entry.number}. ${targetTitle(source.clause, draft.clauses)}`,
        body: draft.clauses[source.clause], order, approval: row.approval,
        law: governingLawName(parseGoverningLaw(row.lawCode, row.lawCustomName) ?? null) }
    })
    return passages.every(passage => passage !== null) ? passages : null
  })
}
