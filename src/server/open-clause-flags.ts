// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import type { NoteReason } from "../lib/clause-notes.ts"
import { withOrganisationRead, type OrganisationScope } from "./organisations.ts"

type OpenFlag = {
  id: string; projectId: string; project: string; contractId: string; title: string
  reason: NoteReason; author: string; assignee: string | null; excerpt: string; truncated: boolean; orphaned: boolean
}

const scopeOfOpenFlags = `
  WITH visible_organisation AS (
    SELECT organisation.organisation_id FROM crossclause.organisation AS organisation
    JOIN crossclause.membership AS colleague USING (organisation_id)
    WHERE organisation.organisation_id = $1 AND colleague.account_id = $2 AND colleague.revoked_at IS NULL
      AND (colleague.permission_role = 'owner' OR (NOT $3::boolean AND colleague.permission_role IN ('editor', 'reviewer')))
      AND (NOT $3::boolean OR NOT organisation.isolated)
  ), flags AS (
    SELECT note.*, project.name AS project_name, contract.title, contract.head_revision
    FROM visible_organisation
    JOIN crossclause.clause_note AS note USING (organisation_id)
    JOIN crossclause.project AS project USING (organisation_id, project_id)
    JOIN crossclause.contract AS contract USING (organisation_id, project_id, contract_id)
    WHERE project.archived_at IS NULL AND note.reason <> 'note' AND (
      SELECT activity.kind FROM crossclause.clause_note_activity AS activity
      WHERE (activity.organisation_id, activity.project_id, activity.contract_id, activity.note_id)
        = (note.organisation_id, note.project_id, note.contract_id, note.note_id)
        AND activity.applied AND activity.kind IN ('resolve', 'reopen')
      ORDER BY activity.position DESC LIMIT 1
    ) IS DISTINCT FROM 'resolve'
  )
`

export function listOpenClauseFlags(pool: Pool, scope: OrganisationScope) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<OpenFlag>(`${scopeOfOpenFlags}
      SELECT flags.note_id AS id, flags.project_id AS "projectId", flags.project_name AS project,
        flags.contract_id AS "contractId", flags.title, flags.reason, flags.author_name AS author, assignment.assignee_name AS assignee,
        left(flags.body, 300) AS excerpt, char_length(flags.body) > 300 AS truncated,
        NOT ((head.draft -> 'clauses') ? flags.clause_id) AS orphaned
      FROM flags JOIN crossclause.contract_revision AS head
        ON (head.organisation_id, head.project_id, head.contract_id, head.revision)
          = (flags.organisation_id, flags.project_id, flags.contract_id, flags.head_revision)
      LEFT JOIN LATERAL (
        SELECT activity.assignee_name FROM crossclause.clause_note_activity AS activity
        WHERE (activity.organisation_id, activity.project_id, activity.contract_id, activity.note_id)
          = (flags.organisation_id, flags.project_id, flags.contract_id, flags.note_id)
          AND activity.applied AND activity.kind IN ('assign', 'unassign')
        ORDER BY activity.position DESC LIMIT 1
      ) AS assignment ON TRUE
      ORDER BY flags.project_name, flags.title, flags.contract_id, flags.created_at DESC, flags.note_id
    `, [scope.organisationId, scope.actorId, false])
    return rows
  })
}

export function countOpenClauseFlags(pool: Pool, scope: OrganisationScope, location: "home" | "workspace" = "home") {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<{ count: number }>(`${scopeOfOpenFlags}
      SELECT count(flags.note_id)::integer AS count FROM visible_organisation LEFT JOIN flags USING (organisation_id)
      GROUP BY visible_organisation.organisation_id
    `, [scope.organisationId, scope.actorId, location === "home"])
    return rows[0]?.count ?? null
  })
}
