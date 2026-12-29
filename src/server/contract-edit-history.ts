// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import type { ClauseId } from "../lib/contract.ts"
import type { ContractScope } from "./contracts.ts"
import { withOrganisationRead } from "./organisations.ts"

type ChangedSetting = "governingLaw" | "letterhead" | "reviewDates" | "draftingBrief" | "companyProfile"

type ContractEditGroup = {
  firstRevision: number
  lastRevision: number
  firstSavedAt: Date
  lastSavedAt: Date
  authorId: string
  authorName: string
  clauseId: ClauseId | null
  clauseTitle: string | null
  restoredFrom: number | null
  undoesRevision: number | null
  setting: ChangedSetting | null
  proposalBatch: boolean
  bankDetails: boolean
}

export function listContractEditGroups(pool: Pool, scope: ContractScope, before?: number) {
  const pageSize = 30
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<ContractEditGroup>(`
      WITH visibility AS (
        SELECT crossclause.can_edit_project($1, $2) AS can_edit, EXISTS (
          SELECT FROM crossclause.membership AS owner
          WHERE owner.organisation_id = $1 AND owner.account_id = $6
            AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL
        ) AS is_owner
      ), checkpoints AS (
        SELECT DISTINCT revision FROM crossclause.contract_snapshot
        WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3
      ), changes AS (
        SELECT saved.revision,
          (saved.editor_session_id IS NOT NULL OR saved.restored_from IS NOT NULL OR saved.undoes_revision IS NOT NULL
            OR saved.proposal_batch OR saved.bank_details_clause IS NOT NULL) AS tracked,
          CASE WHEN previous.revision IS NOT NULL THEN CASE
            WHEN (saved.governing_law_code, saved.governing_law_custom_name) IS DISTINCT FROM
              (previous.governing_law_code, previous.governing_law_custom_name) THEN 'governingLaw'
            WHEN saved.letterhead IS DISTINCT FROM previous.letterhead THEN 'letterhead'
            WHEN (saved.intended_execution_date, saved.assessment_date) IS DISTINCT FROM
              (previous.intended_execution_date, previous.assessment_date) THEN 'reviewDates'
            WHEN visibility.can_edit AND saved.drafting_brief IS DISTINCT FROM previous.drafting_brief THEN 'draftingBrief'
            WHEN visibility.is_owner AND saved.company_profile_version IS DISTINCT FROM previous.company_profile_version THEN 'companyProfile'
          END END AS setting,
          CASE WHEN saved.editor_clause_id IS NOT NULL
            AND saved.editor_clause_id = lag(saved.editor_clause_id) OVER revisions
            AND saved.created_by = lag(saved.created_by) OVER revisions
            AND saved.editor_session_id = lag(saved.editor_session_id) OVER revisions
            AND checkpoint.revision IS NULL THEN 0 ELSE 1 END AS starts_group
        FROM crossclause.contract_revision AS saved
        CROSS JOIN visibility
        LEFT JOIN checkpoints AS checkpoint ON checkpoint.revision = saved.revision - 1
        LEFT JOIN crossclause.contract_revision AS previous
          ON (previous.organisation_id, previous.project_id, previous.contract_id, previous.revision) =
            ($1, $2, $3, saved.revision - 1)
          AND NOT saved.draft_edited AND saved.editor_session_id IS NULL
          AND saved.restored_from IS NULL AND saved.undoes_revision IS NULL
        WHERE saved.organisation_id = $1 AND saved.project_id = $2 AND saved.contract_id = $3
          AND ($4::integer IS NULL OR saved.revision < $4)
        WINDOW revisions AS (ORDER BY saved.revision)
      ), numbered AS (
        SELECT revision, tracked, setting, sum(starts_group) OVER (ORDER BY revision) AS edit_group
        FROM changes
      ), groups AS (
        SELECT min(revision) AS first_revision, max(revision) AS last_revision, max(setting) AS setting
        FROM numbered WHERE tracked OR setting IS NOT NULL
        GROUP BY edit_group ORDER BY last_revision DESC LIMIT $5
      )
      SELECT groups.first_revision AS "firstRevision", groups.last_revision AS "lastRevision",
        first_save.created_at AS "firstSavedAt", last_save.created_at AS "lastSavedAt",
        last_save.created_by AS "authorId", last_save.author_name AS "authorName", changed.clause AS "clauseId",
        last_save.draft->'clauses'->changed.clause->'attrs'->>'title' AS "clauseTitle",
        last_save.restored_from AS "restoredFrom", last_save.undoes_revision AS "undoesRevision",
        last_save.proposal_batch AS "proposalBatch", last_save.bank_details_clause IS NOT NULL AS "bankDetails", groups.setting
      FROM groups
      JOIN crossclause.contract_revision AS first_save ON
        (first_save.organisation_id, first_save.project_id, first_save.contract_id, first_save.revision) =
        ($1, $2, $3, groups.first_revision)
      JOIN crossclause.contract_revision AS last_save ON
        (last_save.organisation_id, last_save.project_id, last_save.contract_id, last_save.revision) =
        ($1, $2, $3, groups.last_revision)
      CROSS JOIN LATERAL (SELECT coalesce(last_save.editor_clause_id, last_save.bank_details_clause) AS clause) AS changed
      ORDER BY groups.last_revision DESC
    `, [scope.organisationId, scope.projectId, scope.contractId, before ?? null, pageSize + 1, scope.actorId])
    const groups = rows.slice(0, pageSize)
    return { groups, olderThan: rows.length > pageSize ? groups.at(-1)?.firstRevision : undefined }
  })
}
