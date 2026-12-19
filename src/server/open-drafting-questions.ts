// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { parseDraftingBrief } from "../lib/drafting-brief.ts"
import { contractDraftingQuestions } from "../lib/drafting-questions.ts"
import { draftingDecisionRowsSql } from "./drafting-decisions.ts"
import { withOrganisationRead, type OrganisationScope } from "./organisations.ts"

type DraftingQuestionRow = {
  projectId: string; project: string; contractId: string; title: string
  starterId: string | null; starterVersion: number | null; brief: unknown
  recorded: { question: string; state: string; needsReview: boolean }[]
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
          jsonb_strip_nulls(jsonb_build_object(
            'paymentTiming', head.drafting_brief->'paymentTiming', 'ourRole', head.drafting_brief->'ourRole',
            'paymentBasis', head.drafting_brief->'paymentBasis', 'paymentCurrency', head.drafting_brief->'paymentCurrency',
            'notApplicable', head.drafting_brief->'notApplicable'
          )) AS brief, coalesce((
            SELECT jsonb_agg(jsonb_build_object('question', decision.question, 'state', decision.state, 'needsReview', decision."needsReview"))
            FROM (${draftingDecisionRowsSql("directory")}) AS decision
          ), '[]'::jsonb) AS recorded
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
      const recorded = new Map(row.recorded.map(decision => [decision.question, decision]))
      const questions = contractDraftingQuestions(row.starterId, row.starterVersion, parseDraftingBrief(row.brief)).flatMap(question => {
        const decision = recorded.get(question.id)
        return !decision || decision.state === "reopened" || decision.needsReview
          ? [{ ...question, needsReview: decision?.needsReview ?? false }] : []
      })
      return questions.length ? [{ projectId: row.projectId, project: row.project, contractId: row.contractId,
        title: row.title, questions }] : []
    })
  })
}
