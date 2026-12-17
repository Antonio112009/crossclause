// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { validUuid, withOrganisationRead, withOrganisationWrite, type OrganisationScope } from "./organisations.ts"
import {
  discussionInboxRows, insertDiscussionReceipts, recentNotificationLimit, setReplyNotificationRead,
  validDiscussionNotificationType, type DiscussionNotificationType,
} from "./reply-notifications.ts"

type CheckNotificationType = "check-completed" | "check-failed"
export type WorkspaceNotificationType = DiscussionNotificationType | CheckNotificationType

export function validWorkspaceNotificationType(type: unknown): type is WorkspaceNotificationType {
  return validDiscussionNotificationType(type) || type === "check-completed" || type === "check-failed"
}

export type WorkspaceNotificationKey = {
  projectId: string
  contractId: string
  subjectId: string
  eventId: string
  source: "discussion" | "check"
}

type WorkspaceNotification = WorkspaceNotificationKey & {
  contractTitle: string
  projectTitle: string
  author: string | null
  type: WorkspaceNotificationType
  at: Date
  read: boolean
}

export function listWorkspaceNotifications(pool: Pool, scope: OrganisationScope,
  filter: { projectId?: string; unreadOnly?: boolean; type?: WorkspaceNotificationType } = {}) {
  if (filter.projectId !== undefined && !validUuid(filter.projectId)) throw Error("Invalid notification project")
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<WorkspaceNotification & { unread: number }>(`
      WITH candidates AS (
        SELECT discussion.*, 'discussion' AS source FROM (${discussionInboxRows}) AS discussion
        UNION ALL
        SELECT organisation_id, project_id, contract_id, snapshot_id, run_id, NULL::text, event_type,
          occurred_at, receipt.read_at, 'check'
        FROM crossclause.integrity_run_notification AS run
        LEFT JOIN crossclause.integrity_run_receipt AS receipt
          USING (organisation_id, project_id, contract_id, run_id, recipient_id)
      )
      SELECT project_id AS "projectId", contract_id AS "contractId", subject_id AS "subjectId", event_id AS "eventId",
        contract.title AS "contractTitle", project.name AS "projectTitle", author, source, occurred_at AS at,
        event_type AS type, read_at IS NOT NULL AS read, (count(*) FILTER (WHERE read_at IS NULL) OVER ())::integer AS unread
      FROM candidates
      JOIN crossclause.contract AS contract USING (organisation_id, project_id, contract_id)
      JOIN crossclause.project AS project USING (organisation_id, project_id)
      WHERE organisation_id = $1 AND ($2::uuid IS NULL OR project_id = $2)
        AND (NOT $3::boolean OR read_at IS NULL) AND ($5::text IS NULL OR event_type = $5)
      ORDER BY occurred_at DESC, project_id DESC, contract_id DESC, subject_id DESC, event_id DESC, source
      LIMIT $4
    `, [scope.organisationId, filter.projectId ?? null, filter.unreadOnly ?? false, recentNotificationLimit + 1, filter.type ?? null])
    return { notifications: rows.slice(0, recentNotificationLimit), unread: rows[0]?.unread ?? 0,
      more: rows.length > recentNotificationLimit }
  })
}

export function setWorkspaceNotificationRead(pool: Pool, scope: OrganisationScope, key: WorkspaceNotificationKey, read: boolean) {
  const { projectId, contractId, subjectId, eventId, source } = key
  if (![projectId, contractId, subjectId, eventId].every(validUuid) || typeof read !== "boolean") return Promise.resolve(false)
  if (source === "discussion") return setReplyNotificationRead(pool, scope, {
    projectId, contractId, noteId: subjectId, activityId: eventId,
  }, read)
  if (source !== "check") return Promise.resolve(false)
  const mutation = read
    ? `INSERT INTO crossclause.integrity_run_receipt (organisation_id, project_id, contract_id, run_id, recipient_id)
       SELECT organisation_id, project_id, contract_id, run_id, recipient_id FROM eligible ON CONFLICT DO NOTHING`
    : `DELETE FROM crossclause.integrity_run_receipt AS receipt USING eligible
       WHERE (receipt.organisation_id, receipt.project_id, receipt.contract_id, receipt.run_id, receipt.recipient_id)
         = (eligible.organisation_id, eligible.project_id, eligible.contract_id, eligible.run_id, eligible.recipient_id)`
  return withOrganisationWrite(pool, scope, async client => {
    const { rows } = await client.query<{ found: boolean }>(`
      WITH eligible AS MATERIALIZED (
        SELECT organisation_id, project_id, contract_id, run_id, recipient_id
        FROM crossclause.integrity_run_notification
        WHERE (organisation_id, project_id, contract_id, snapshot_id, run_id) = ($1, $2, $3, $4, $5)
      ), applied AS (${mutation})
      SELECT EXISTS (SELECT FROM eligible) AS found
    `, [scope.organisationId, projectId, contractId, subjectId, eventId])
    return rows[0].found
  })
}

export function markWorkspaceNotificationsRead(pool: Pool, scope: OrganisationScope, projectId?: string,
  type?: WorkspaceNotificationType) {
  if (projectId !== undefined && !validUuid(projectId)) throw Error("Invalid notification project")
  return withOrganisationWrite(pool, scope, async client => {
    const values = [scope.organisationId, projectId ?? null, type ?? null]
    await client.query(insertDiscussionReceipts, values)
    await client.query(`
      INSERT INTO crossclause.integrity_run_receipt (organisation_id, project_id, contract_id, run_id, recipient_id)
      SELECT organisation_id, project_id, contract_id, run_id, recipient_id
      FROM crossclause.integrity_run_notification
      WHERE organisation_id = $1 AND ($2::uuid IS NULL OR project_id = $2)
        AND ($3::text IS NULL OR event_type = $3)
      ON CONFLICT DO NOTHING
    `, values)
    return true
  })
}
