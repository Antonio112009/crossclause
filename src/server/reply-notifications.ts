// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { validUuid, withOrganisationRead, withOrganisationWrite, type OrganisationScope } from "./organisations.ts"

export type ReplyNotificationKey = {
  projectId: string
  contractId: string
  noteId: string
  activityId: string
}

type ReplyNotification = ReplyNotificationKey & {
  contractTitle: string
  author: string
  at: Date
  read: boolean
}

export const recentNotificationLimit = 25

export function listReplyNotifications(pool: Pool, scope: OrganisationScope) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<ReplyNotification & { unread: number }>(`
      SELECT project_id AS "projectId", contract_id AS "contractId", note_id AS "noteId", activity_id AS "activityId",
        contract.title AS "contractTitle", reply.reply_author AS author, reply.replied_at AS at,
        receipt.read_at IS NOT NULL AS read, (count(*) FILTER (WHERE receipt.read_at IS NULL) OVER ())::integer AS unread
      FROM crossclause.clause_reply_notification AS reply
      JOIN crossclause.contract AS contract USING (organisation_id, project_id, contract_id)
      LEFT JOIN crossclause.clause_reply_receipt AS receipt
        USING (organisation_id, project_id, contract_id, note_id, activity_id, recipient_id)
      WHERE organisation_id = $1
      ORDER BY reply.replied_at DESC, project_id DESC, contract_id DESC, note_id DESC, activity_id DESC
      LIMIT $2
    `, [scope.organisationId, recentNotificationLimit + 1])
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
