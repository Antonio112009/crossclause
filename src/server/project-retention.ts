// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { projectRetentionFields, validProjectRetentionPeriod, type ProjectRetentionPeriods } from "../lib/project-retention.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite } from "./organisations.ts"
import type { ProjectScope } from "./projects.ts"

type ProjectRetention = ProjectRetentionPeriods & {
  version: number
  author: string | null
  recordedAt: Date | null
  held: boolean
  archiveReviewAt: Date | null
  archiveDue: boolean
  discussionsDue: string | null
  checksDue: string | null
}

const ownerProject = `
  SELECT project.organisation_id, project.project_id, project.archived_at
  FROM crossclause.project AS project
  JOIN crossclause.membership AS owner USING (organisation_id)
  WHERE project.organisation_id = $1 AND project.project_id = $2 AND owner.account_id = $3
    AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL`

const latestPolicy = `
  SELECT version, archive_days, discussion_days, check_days, author_name, recorded_at
  FROM crossclause.project_retention_event
  WHERE organisation_id = $1 AND project_id = $2
  ORDER BY version DESC LIMIT 1`

const samePeriods = "(policy.archive_days, policy.discussion_days, policy.check_days) IS NOT DISTINCT FROM ($6::integer, $7::integer, $8::integer)"

export function readProjectRetention(pool: Pool, scope: ProjectScope, reviewedAt = new Date()) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<ProjectRetention>(`
      SELECT coalesce(policy.version, 0) AS version, policy.archive_days AS "archiveDays",
        policy.discussion_days AS "discussionDays", policy.check_days AS "checkDays",
        policy.author_name AS author, policy.recorded_at AS "recordedAt", coalesce(hold.active, false) AS held,
        CASE WHEN hold.active IS NOT TRUE THEN dates.archive_at END AS "archiveReviewAt",
        coalesce(hold.active IS NOT TRUE AND dates.archive_at <= $4, false) AS "archiveDue",
        CASE WHEN hold.active IS NOT TRUE AND dates.discussion_cutoff IS NOT NULL THEN (
          SELECT count(*)::text
          FROM crossclause.clause_note AS note
          WHERE note.organisation_id = project.organisation_id AND note.project_id = project.project_id
            AND note.created_at <= dates.discussion_cutoff
            AND NOT EXISTS (
              SELECT FROM crossclause.clause_note_activity AS activity
              WHERE (activity.organisation_id, activity.project_id, activity.contract_id, activity.note_id)
                = (note.organisation_id, note.project_id, note.contract_id, note.note_id)
                AND activity.applied AND activity.created_at > dates.discussion_cutoff
            )
        ) END AS "discussionsDue",
        CASE WHEN hold.active IS NOT TRUE AND dates.check_cutoff IS NOT NULL THEN (
          SELECT count(*)::text
          FROM crossclause.integrity_run AS run
          WHERE run.organisation_id = project.organisation_id AND run.project_id = project.project_id
            AND run.status = 'completed' AND run.updated_at <= dates.check_cutoff
        ) END AS "checksDue"
      FROM (${ownerProject}) AS project
      LEFT JOIN (${latestPolicy}) AS policy ON true
      LEFT JOIN (
        SELECT active FROM crossclause.project_preservation_hold_event
        WHERE organisation_id = $1 AND project_id = $2 ORDER BY version DESC LIMIT 1
      ) AS hold ON true
      CROSS JOIN LATERAL (
        SELECT project.archived_at + policy.archive_days * interval '24 hours' AS archive_at,
          $4::timestamptz - policy.discussion_days * interval '24 hours' AS discussion_cutoff,
          $4::timestamptz - policy.check_days * interval '24 hours' AS check_cutoff
      ) AS dates
    `, [scope.organisationId, scope.projectId, scope.actorId, reviewedAt])
    return rows[0] ?? null
  })
}

export function saveProjectRetention(pool: Pool, scope: ProjectScope, input: {
  base: number; requestId: string; periods: ProjectRetentionPeriods
}) {
  const { base, requestId, periods } = input
  if (![scope.projectId, requestId].every(validUuid) || !Number.isInteger(base) ||
      base < 0 || base >= 2_147_483_647 || !projectRetentionFields.every(field => validProjectRetentionPeriod(periods[field]))) {
    return Promise.resolve("invalid" as const)
  }

  const values = [scope.organisationId, scope.projectId, scope.actorId, base, requestId,
    periods.archiveDays, periods.discussionDays, periods.checkDays]
  return withOrganisationWrite(pool, scope, async client => {
    const inserted = await client.query(`
      INSERT INTO crossclause.project_retention_event
        (organisation_id, project_id, version, request_id, archive_days, discussion_days, check_days, recorded_by, author_name)
      SELECT project.organisation_id, project.project_id, $4::integer + 1, $5::uuid, $6, $7, $8, actor.account_id, actor.display_name
      FROM (${ownerProject}) AS project
      JOIN crossclause.account AS actor ON actor.account_id = $3 AND actor.auth_user_id = $3
      LEFT JOIN (${latestPolicy}) AS policy ON true
      WHERE coalesce(policy.version, 0) = $4 AND NOT (${samePeriods})
      ON CONFLICT DO NOTHING
    `, values)
    if (inserted.rowCount) return "saved"

    const { rows } = await client.query<{ exactRetry: boolean; unchanged: boolean }>(`
      SELECT coalesce(request.version = $4::integer + 1 AND request.recorded_by = $3 AND
        (request.archive_days, request.discussion_days, request.check_days) IS NOT DISTINCT FROM ($6::integer, $7::integer, $8::integer), false) AS "exactRetry",
        request.version IS NULL AND coalesce(policy.version, 0) = $4 AND (${samePeriods}) AS unchanged
      FROM (${ownerProject}) AS project
      LEFT JOIN (${latestPolicy}) AS policy ON true
      LEFT JOIN crossclause.project_retention_event AS request
        ON request.organisation_id = project.organisation_id AND request.project_id = project.project_id AND request.request_id = $5
    `, values)
    const result = rows[0]
    if (!result) return "unavailable"
    if (result.exactRetry) return "saved"
    return result.unchanged ? "unchanged" : "conflict"
  })
}
