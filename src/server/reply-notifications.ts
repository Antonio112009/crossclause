// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { validUuid, withOrganisationRead, withOrganisationWrite, type OrganisationScope } from "./organisations.ts"

export type ReplyNotificationKey = {
  projectId: string
  contractId: string
  noteId: string
  activityId: string
}

export type DiscussionNotificationType = "reply" | "mention" | "assignment"

export const validDiscussionNotificationType = (type: unknown): type is DiscussionNotificationType =>
  type === "reply" || type === "mention" || type === "assignment"

type ReplyNotification = ReplyNotificationKey & {
  contractTitle: string
  projectTitle: string
  author: string
  type: DiscussionNotificationType
  at: Date
  read: boolean
}

export const recentNotificationLimit = 25

export const discussionInboxRows = `
  SELECT organisation_id, project_id, contract_id, note_id AS subject_id, activity_id AS event_id,
    reply.reply_author AS author, reply.event_type, reply.replied_at AS occurred_at, receipt.read_at
  FROM crossclause.clause_reply_notification AS reply
  LEFT JOIN crossclause.clause_reply_receipt AS receipt
    USING (organisation_id, project_id, contract_id, note_id, activity_id, recipient_id)
`

export const insertDiscussionReceipts = `
  INSERT INTO crossclause.clause_reply_receipt (organisation_id, project_id, contract_id, note_id, activity_id, recipient_id)
  SELECT organisation_id, project_id, contract_id, note_id, activity_id, recipient_id
  FROM crossclause.clause_reply_notification
  WHERE organisation_id = $1 AND ($2::uuid IS NULL OR project_id = $2)
    AND ($3::text[] IS NULL OR event_type = ANY($3))
  ON CONFLICT DO NOTHING
`

export function listReplyNotifications(pool: Pool, scope: OrganisationScope,
  filter: { projectId?: string; unreadOnly?: boolean; type?: DiscussionNotificationType } = {}) {
  if (filter.projectId !== undefined && !validUuid(filter.projectId)) throw Error("Invalid notification project")
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<ReplyNotification & { unread: number }>(`
      SELECT project_id AS "projectId", contract_id AS "contractId", subject_id AS "noteId", event_id AS "activityId",
        contract.title AS "contractTitle", project.name AS "projectTitle", author, occurred_at AS at,
        event_type AS type, read_at IS NOT NULL AS read, (count(*) FILTER (WHERE read_at IS NULL) OVER ())::integer AS unread
      FROM (${discussionInboxRows}) AS reply
      JOIN crossclause.contract AS contract USING (organisation_id, project_id, contract_id)
      JOIN crossclause.project AS project USING (organisation_id, project_id)
      WHERE organisation_id = $1 AND ($2::uuid IS NULL OR project_id = $2)
        AND (NOT $3::boolean OR read_at IS NULL)
        AND ($5::text IS NULL OR event_type = $5)
      ORDER BY occurred_at DESC, project_id DESC, contract_id DESC, subject_id DESC, event_id DESC
      LIMIT $4
    `, [scope.organisationId, filter.projectId ?? null, filter.unreadOnly ?? false, recentNotificationLimit + 1, filter.type ?? null])
    return { notifications: rows.slice(0, recentNotificationLimit), unread: rows[0]?.unread ?? 0,
      more: rows.length > recentNotificationLimit }
  })
}

export function setReplyNotificationRead(pool: Pool, scope: OrganisationScope, key: ReplyNotificationKey, read: boolean) {
  const { projectId, contractId, noteId, activityId } = key
  if (![projectId, contractId, noteId, activityId].every(validUuid) || typeof read !== "boolean") return Promise.resolve(false)
  const mutation = read
    ? `INSERT INTO crossclause.clause_reply_receipt
        (organisation_id, project_id, contract_id, note_id, activity_id, recipient_id)
       SELECT organisation_id, project_id, contract_id, note_id, activity_id, recipient_id FROM eligible
       ON CONFLICT DO NOTHING`
    : `DELETE FROM crossclause.clause_reply_receipt AS receipt USING eligible
       WHERE (receipt.organisation_id, receipt.project_id, receipt.contract_id, receipt.note_id, receipt.activity_id, receipt.recipient_id)
         = (eligible.organisation_id, eligible.project_id, eligible.contract_id, eligible.note_id, eligible.activity_id, eligible.recipient_id)`
  return withOrganisationWrite(pool, scope, async client => {
    const { rows } = await client.query<{ found: boolean }>(`
      WITH eligible AS MATERIALIZED (
        SELECT organisation_id, project_id, contract_id, note_id, activity_id, recipient_id
        FROM crossclause.clause_reply_notification
        WHERE (organisation_id, project_id, contract_id, note_id, activity_id) = ($1, $2, $3, $4, $5)
      ), applied AS (${mutation})
      SELECT EXISTS (SELECT FROM eligible) AS found
    `, [scope.organisationId, projectId, contractId, noteId, activityId])
    return rows[0].found
  })
}

export function markReplyNotificationsRead(pool: Pool, scope: OrganisationScope, projectId?: string, type?: DiscussionNotificationType) {
  if (projectId !== undefined && !validUuid(projectId)) throw Error("Invalid notification project")
  return withOrganisationWrite(pool, scope, async client => {
    const { rowCount } = await client.query(insertDiscussionReceipts, [scope.organisationId, projectId ?? null, type ? [type] : null])
    return rowCount ?? 0
  })
}
