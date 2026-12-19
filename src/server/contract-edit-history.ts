// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import type { ClauseId } from "../lib/contract.ts"
import type { ContractScope } from "./contracts.ts"
import { withOrganisationRead } from "./organisations.ts"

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
}

export function listContractEditGroups(pool: Pool, scope: ContractScope, before?: number) {
  const pageSize = 30
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<ContractEditGroup>(`
      WITH checkpoints AS (
        SELECT DISTINCT revision FROM crossclause.contract_snapshot
        WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3
      ), changes AS (
        SELECT saved.revision,
          (saved.editor_session_id IS NOT NULL OR saved.restored_from IS NOT NULL OR saved.undoes_revision IS NOT NULL) AS tracked,
          CASE WHEN saved.editor_clause_id IS NOT NULL
            AND saved.editor_clause_id = lag(saved.editor_clause_id) OVER revisions
            AND saved.created_by = lag(saved.created_by) OVER revisions
            AND saved.editor_session_id = lag(saved.editor_session_id) OVER revisions
            AND checkpoint.revision IS NULL THEN 0 ELSE 1 END AS starts_group
        FROM crossclause.contract_revision AS saved
        LEFT JOIN checkpoints AS checkpoint ON checkpoint.revision = saved.revision - 1
        WHERE saved.organisation_id = $1 AND saved.project_id = $2 AND saved.contract_id = $3
          AND ($4::integer IS NULL OR saved.revision < $4)
        WINDOW revisions AS (ORDER BY saved.revision)
      ), numbered AS (
        SELECT revision, tracked, sum(starts_group) OVER (ORDER BY revision) AS edit_group
        FROM changes
      ), groups AS (
        SELECT min(revision) AS first_revision, max(revision) AS last_revision
        FROM numbered WHERE tracked
        GROUP BY edit_group ORDER BY last_revision DESC LIMIT $5
      )
      SELECT groups.first_revision AS "firstRevision", groups.last_revision AS "lastRevision",
        first_save.created_at AS "firstSavedAt", last_save.created_at AS "lastSavedAt",
        last_save.created_by AS "authorId", last_save.author_name AS "authorName", last_save.editor_clause_id AS "clauseId",
        last_save.draft->'clauses'->last_save.editor_clause_id->'attrs'->>'title' AS "clauseTitle",
        last_save.restored_from AS "restoredFrom", last_save.undoes_revision AS "undoesRevision"
      FROM groups
      JOIN crossclause.contract_revision AS first_save ON
        (first_save.organisation_id, first_save.project_id, first_save.contract_id, first_save.revision) =
        ($1, $2, $3, groups.first_revision)
      JOIN crossclause.contract_revision AS last_save ON
        (last_save.organisation_id, last_save.project_id, last_save.contract_id, last_save.revision) =
        ($1, $2, $3, groups.last_revision)
      ORDER BY groups.last_revision DESC
    `, [scope.organisationId, scope.projectId, scope.contractId, before ?? null, pageSize + 1])
    const groups = rows.slice(0, pageSize)
    return { groups, olderThan: rows.length > pageSize ? groups.at(-1)?.firstRevision : undefined }
  })
}
