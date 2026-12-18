// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { validUuid, withOrganisationRead, withOrganisationWrite, type OrganisationScope } from "./organisations.ts"
import {
  discussionInboxRows, insertDiscussionReceipts, recentNotificationLimit, setReplyNotificationRead,
  type DiscussionNotificationType,
} from "./reply-notifications.ts"

type CheckNotificationType = "check-completed" | "check-failed"
export type WorkspaceNotificationType = DiscussionNotificationType | CheckNotificationType | "review-request"

export type WorkspaceNotificationPriority = "attention" | "routine"

const priorities = {
  reply: "routine",
  mention: "routine",
  assignment: "attention",
  "check-completed": "routine",
  "check-failed": "attention",
  "review-request": "attention",
} satisfies Record<WorkspaceNotificationType, WorkspaceNotificationPriority>

export function validWorkspaceNotificationType(type: unknown): type is WorkspaceNotificationType {
  return typeof type === "string" && Object.hasOwn(priorities, type)
}

export function validWorkspaceNotificationPriority(value: unknown): value is WorkspaceNotificationPriority {
  return value === "attention" || value === "routine"
}

export function workspaceNotificationPriority(type: WorkspaceNotificationType) {
  return priorities[type]
}

function typesInScope(type?: WorkspaceNotificationType, priority?: WorkspaceNotificationPriority) {
  if (!priority) return type ? [type] : null
  return Object.entries(priorities)
    .filter(([candidate, category]) => category === priority && (!type || type === candidate))
    .map(([candidate]) => candidate)
}

export type WorkspaceNotificationKey = {
  projectId: string
  contractId: string
  subjectId: string
  eventId: string
  source: "discussion" | "check" | "review"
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
  filter: { projectId?: string; unreadOnly?: boolean; type?: WorkspaceNotificationType; priority?: WorkspaceNotificationPriority } = {}) {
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
        UNION ALL
        SELECT organisation_id, project_id, contract_id, snapshot_id, snapshot_id, author, event_type,
          occurred_at, receipt.read_at, 'review'
        FROM crossclause.snapshot_review_notification
        LEFT JOIN crossclause.snapshot_review_receipt AS receipt
          USING (organisation_id, project_id, contract_id, revision, recipient_id)
      )
      SELECT project_id AS "projectId", contract_id AS "contractId", subject_id AS "subjectId", event_id AS "eventId",
        contract.title AS "contractTitle", project.name AS "projectTitle", author, source, occurred_at AS at,
        event_type AS type, read_at IS NOT NULL AS read, (count(*) FILTER (WHERE read_at IS NULL) OVER ())::integer AS unread
      FROM candidates
      JOIN crossclause.contract AS contract USING (organisation_id, project_id, contract_id)
      JOIN crossclause.project AS project USING (organisation_id, project_id)
      WHERE organisation_id = $1 AND ($2::uuid IS NULL OR project_id = $2)
        AND (NOT $3::boolean OR read_at IS NULL) AND ($5::text[] IS NULL OR event_type = ANY($5))
      ORDER BY occurred_at DESC, project_id DESC, contract_id DESC, subject_id DESC, event_id DESC, source
      LIMIT $4
    `, [scope.organisationId, filter.projectId ?? null, filter.unreadOnly ?? false, recentNotificationLimit + 1,
      typesInScope(filter.type, filter.priority)])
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
  if (source !== "check" && source !== "review") return Promise.resolve(false)
  const receipt = source === "review" ? "snapshot_review_receipt" : "integrity_run_receipt"
  const notification = source === "review" ? "snapshot_review_notification" : "integrity_run_notification"
  const recordId = source === "review" ? "revision" : "run_id"
  const eventColumn = source === "review" ? "snapshot_id" : "run_id"
  const keyColumns = `organisation_id, project_id, contract_id, ${recordId}, recipient_id`
  const mutation = read
    ? `INSERT INTO crossclause.${receipt} (${keyColumns})
       SELECT ${keyColumns} FROM eligible ON CONFLICT DO NOTHING`
    : `DELETE FROM crossclause.${receipt} AS receipt USING eligible
       WHERE (receipt.organisation_id, receipt.project_id, receipt.contract_id, receipt.${recordId}, receipt.recipient_id)
         = (eligible.organisation_id, eligible.project_id, eligible.contract_id, eligible.${recordId}, eligible.recipient_id)`
  return withOrganisationWrite(pool, scope, async client => {
    const { rows } = await client.query<{ found: boolean }>(`
      WITH eligible AS MATERIALIZED (
        SELECT ${keyColumns}
        FROM crossclause.${notification}
        WHERE (organisation_id, project_id, contract_id, snapshot_id, ${eventColumn}) = ($1, $2, $3, $4, $5)
      ), applied AS (${mutation})
      SELECT EXISTS (SELECT FROM eligible) AS found
    `, [scope.organisationId, projectId, contractId, subjectId, eventId])
    return rows[0].found
  })
}

export function markWorkspaceNotificationsRead(pool: Pool, scope: OrganisationScope, projectId?: string,
  type?: WorkspaceNotificationType, priority?: WorkspaceNotificationPriority) {
  if (projectId !== undefined && !validUuid(projectId)) throw Error("Invalid notification project")
  return withOrganisationWrite(pool, scope, async client => {
    const values = [scope.organisationId, projectId ?? null, typesInScope(type, priority)]
    await client.query(insertDiscussionReceipts, values)
    await client.query(`
      INSERT INTO crossclause.integrity_run_receipt (organisation_id, project_id, contract_id, run_id, recipient_id)
      SELECT organisation_id, project_id, contract_id, run_id, recipient_id
      FROM crossclause.integrity_run_notification
      WHERE organisation_id = $1 AND ($2::uuid IS NULL OR project_id = $2)
        AND ($3::text[] IS NULL OR event_type = ANY($3))
      ON CONFLICT DO NOTHING
    `, values)
    await client.query(`
      INSERT INTO crossclause.snapshot_review_receipt (organisation_id, project_id, contract_id, revision, recipient_id)
      SELECT organisation_id, project_id, contract_id, revision, recipient_id
      FROM crossclause.snapshot_review_notification
      WHERE organisation_id = $1 AND ($2::uuid IS NULL OR project_id = $2)
        AND ($3::text[] IS NULL OR event_type = ANY($3))
      ON CONFLICT DO NOTHING
    `, values)
    return true
  })
}
