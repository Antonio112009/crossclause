// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { contractDraftingQuestions } from "../lib/drafting-questions.ts"
import { withOrganisationRead, type OrganisationScope } from "./organisations.ts"

type DraftingQuestionRow = {
  projectId: string; project: string; contractId: string; title: string
  starterId: string | null; starterVersion: number | null; paymentTiming: string | null; recorded: string[]
}

export function openOrganisationDraftingQuestions(pool: Pool, scope: OrganisationScope, location: "workspace" | "home" = "workspace") {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<DraftingQuestionRow | { projectId: null }>(`
      WITH visible_organisation AS (
        SELECT organisation.organisation_id FROM crossclause.organisation AS organisation
        JOIN crossclause.membership AS colleague USING (organisation_id)
        WHERE organisation.organisation_id = $1 AND colleague.account_id = $2 AND colleague.revoked_at IS NULL
          AND (colleague.permission_role = 'owner' OR (NOT $3::boolean AND colleague.permission_role = 'editor'))
          AND (NOT $3::boolean OR NOT organisation.isolated)
      )
      SELECT draft.* FROM visible_organisation LEFT JOIN LATERAL (
        SELECT c.project_id AS "projectId", project.name AS project, c.contract_id AS "contractId", c.title,
          c.starter_template_id AS "starterId", c.starter_template_version AS "starterVersion",
          head.drafting_brief->>'paymentTiming' AS "paymentTiming", ARRAY(
            SELECT latest.question_key FROM (
              SELECT DISTINCT ON (decision.question_key) decision.question_key, decision.state
              FROM crossclause.drafting_question_decision AS decision
              WHERE (decision.organisation_id, decision.project_id, decision.contract_id) =
                (c.organisation_id, c.project_id, c.contract_id)
              ORDER BY decision.question_key, decision.position DESC
            ) AS latest WHERE latest.state <> 'reopened'
          ) AS recorded
        FROM crossclause.contract AS c JOIN crossclause.project AS project USING (organisation_id, project_id)
        JOIN crossclause.contract_revision AS head
          ON (head.organisation_id, head.project_id, head.contract_id, head.revision) =
            (c.organisation_id, c.project_id, c.contract_id, c.head_revision)
        WHERE c.organisation_id = visible_organisation.organisation_id
          AND crossclause.can_edit_project(c.organisation_id, c.project_id)
      ) AS draft ON TRUE
      ORDER BY draft.project, draft.title, draft."contractId"
    `, [scope.organisationId, scope.actorId, location === "home"])
    if (!rows.length) return null
    return rows.flatMap(row => {
      if (!row.projectId) return []
      const recorded = new Set(row.recorded)
      const questions = contractDraftingQuestions(row.starterId, row.starterVersion, row.paymentTiming).filter(question => !recorded.has(question.id))
      return questions.length ? [{ projectId: row.projectId, project: row.project, contractId: row.contractId,
        title: row.title, questions }] : []
    })
  })
}
