// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import type { ScheduleReason } from "../lib/agent-schedule.ts"
import { documentConversationsEnabled } from "./chat-enabled.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite, type OrganisationScope } from "./organisations.ts"
import {
  discussionInboxRows, insertDiscussionReceipts, recentNotificationLimit, setReplyNotificationRead,
  type DiscussionNotificationType,
} from "./reply-notifications.ts"

type CheckNotificationType = "check-completed" | "check-failed" | "check-action-required"
type AgentNotificationType = "agent-decision" | "agent-stopped" | "agent-completed" | "schedule-approval" | "schedule-blocked"
  | "playbook-risk"
export type WorkspaceNotificationType = DiscussionNotificationType | CheckNotificationType | AgentNotificationType |
  "review-request" | "colleague-edit" | "finding-assignment"

export type WorkspaceNotificationPriority = "attention" | "routine"

const priorities = {
  reply: "routine",
  mention: "routine",
  assignment: "attention",
  "finding-assignment": "attention",
  "check-completed": "routine",
  "check-failed": "attention",
  "check-action-required": "attention",
  "agent-decision": "attention",
  "agent-stopped": "attention",
  "agent-completed": "routine",
  "schedule-approval": "attention",
  "schedule-blocked": "attention",
  "playbook-risk": "attention",
  "review-request": "attention",
  "colleague-edit": "routine",
} satisfies Record<WorkspaceNotificationType, WorkspaceNotificationPriority>

export function validWorkspaceNotificationType(type: unknown): type is WorkspaceNotificationType {
  return typeof type === "string" && Object.hasOwn(priorities, type) &&
    (!(type.startsWith("agent-") || type.startsWith("schedule-") || type === "playbook-risk") || documentConversationsEnabled())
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
  source: "discussion" | "check" | "review" | "edit" | "finding" | "agent" | "schedule" | "playbook"
}

type WorkspaceNotification = WorkspaceNotificationKey & {
  contractTitle: string
  projectTitle: string
  author: string | null
  type: WorkspaceNotificationType
  at: Date
  read: boolean
  editGroup?: { revision: number; count: number }
  actionCount?: number
  findingReference?: { finding: string; rules: number }
  schedule?: { revision: number; reason: ScheduleReason }
  playbook?: { revision: number; count: number }
}

type NotificationCursor = WorkspaceNotificationKey & { cursorAt: string }

type InboxRow = (WorkspaceNotification & { cursorAt: string; unread: number }) | { eventId: null; unread: number }

export function workspaceNotificationCursor(value: unknown): NotificationCursor | null {
  if (typeof value !== "string" || value.length > 200) return null
  const parts = value.split(",")
  if (parts.length !== 6) return null
  const [cursorAt, projectId, contractId, subjectId, eventId, source] = parts
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/.test(cursorAt) ||
    ![projectId, contractId, subjectId, eventId].every(validUuid) ||
    (source !== "discussion" && source !== "check" && source !== "review" && source !== "edit" &&
      source !== "finding" && source !== "agent" && source !== "schedule" && source !== "playbook")) return null
  const milliseconds = cursorAt.slice(0, 23) + "Z"
  const date = new Date(milliseconds)
  if (!Number.isFinite(date.getTime()) || date.toISOString() !== milliseconds || cursorAt.startsWith("0000")) return null
  return { cursorAt, projectId, contractId, subjectId, eventId, source }
}

// Each task owns one private notification. Keep a single event per
// job and use the same classification for inbox filters and bulk receipts.
const agentEvent = `CASE WHEN state = 'stopped' THEN 'agent-stopped'
                        WHEN attention THEN 'agent-decision'
                        ELSE 'agent-completed' END`
const scheduleEvent = `CASE WHEN pending_reason IN ('permission', 'threshold') THEN 'schedule-approval'
                           ELSE 'schedule-blocked' END`
const scheduleNotice = "pending_id IS NOT NULL AND notice_at IS NOT NULL"
// An earlier assessment stays available for comparison but its warning
// must disappear from all inbox views as soon as the agreement changes.
const playbookNotice = `r.risk_event_id IS NOT NULL AND r.risk_at IS NOT NULL AND r.risk_count > 0
  AND EXISTS (
    SELECT FROM crossclause.contract c
    WHERE (c.organisation_id, c.project_id, c.contract_id, c.head_revision) =
          (r.organisation_id, r.project_id, r.contract_id, r.latest_revision)
  )`

export function unreadAgentAlerts(pool: Pool, scope: OrganisationScope) {
  if (!documentConversationsEnabled()) return Promise.resolve(0)
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<{ total: number }>(`
      SELECT (
        (SELECT count(*) FROM crossclause.background_task
         WHERE organisation_id = $1 AND actor_id = $2 AND notice_at IS NOT NULL
           AND read_at IS NULL AND (attention OR state = 'stopped')) +
        (SELECT count(*) FROM crossclause.agent_schedule
         WHERE organisation_id = $1 AND actor_id = $2 AND ${scheduleNotice} AND read_at IS NULL) +
        (SELECT count(*) FROM crossclause.playbook_record r
         WHERE organisation_id = $1 AND actor_id = $2 AND ${playbookNotice} AND risk_read_at IS NULL)
      )::int AS total
    `, [scope.organisationId, scope.actorId])
    return rows[0].total
  })
}

export function listWorkspaceNotifications(pool: Pool, scope: OrganisationScope, filter: {
  projectId?: string; unreadOnly?: boolean; type?: WorkspaceNotificationType; priority?: WorkspaceNotificationPriority;
  before?: NotificationCursor;
} = {}) {
  if (filter.projectId !== undefined && !validUuid(filter.projectId)) throw Error("Invalid notification project")
  return withOrganisationRead(pool, scope, async client => {
    const { before } = filter
    const { rows } = await client.query<InboxRow>(`
      WITH candidates AS (
        SELECT discussion.*, 'discussion' AS source, NULL::jsonb AS edit_group, NULL::integer AS action_count,
          NULL::jsonb AS finding_reference, NULL::jsonb AS agent_info FROM (${discussionInboxRows}) AS discussion
        UNION ALL
        SELECT organisation_id, project_id, contract_id, snapshot_id, run_id, NULL::text, event_type,
          occurred_at, receipt.read_at, 'check', NULL::jsonb, nullif(run.action_count, 0), NULL::jsonb, NULL::jsonb
        FROM crossclause.integrity_run_notification AS run
        LEFT JOIN crossclause.integrity_run_receipt AS receipt
          USING (organisation_id, project_id, contract_id, run_id, recipient_id)
        UNION ALL
        SELECT organisation_id, project_id, contract_id, snapshot_id, snapshot_id, author, event_type,
          occurred_at, receipt.read_at, 'review', NULL::jsonb, NULL::integer, NULL::jsonb, NULL::jsonb
        FROM crossclause.snapshot_review_notification
        LEFT JOIN crossclause.snapshot_review_receipt AS receipt
          USING (organisation_id, project_id, contract_id, revision, recipient_id)
        UNION ALL
        SELECT organisation_id, project_id, contract_id, event_id, event_id, author, event_type, occurred_at,
          CASE WHEN receipt.read_through_revision >= edits.latest_revision THEN receipt.read_at END, 'edit',
          jsonb_build_object('revision', edits.latest_revision, 'count', edits.change_count), NULL::integer, NULL::jsonb, NULL::jsonb
        FROM crossclause.contract_edit_notification AS edits
        LEFT JOIN crossclause.contract_edit_receipt AS receipt
          USING (organisation_id, project_id, contract_id, event_id, recipient_id)
        UNION ALL
        SELECT organisation_id, project_id, contract_id, snapshot_id, notification_id, author, event_type, occurred_at,
          receipt.read_at, 'finding', NULL::jsonb, NULL::integer,
          jsonb_build_object('finding', assignment.finding, 'rules', assignment.rules_version), NULL::jsonb
        FROM crossclause.integrity_assignment_notification AS assignment
        LEFT JOIN crossclause.integrity_assignment_receipt AS receipt
          USING (organisation_id, project_id, contract_id, notification_id, recipient_id)
        UNION ALL
        SELECT organisation_id, project_id, contract_id, conversation_id, job_id, NULL::text, ${agentEvent},
          notice_at, read_at, 'agent', NULL::jsonb, NULL::integer, NULL::jsonb, NULL::jsonb
        FROM crossclause.background_task
        WHERE $12::boolean AND organisation_id = $1 AND actor_id = $13 AND notice_at IS NOT NULL
        UNION ALL
        SELECT organisation_id, project_id, contract_id, schedule_id, pending_id, NULL::text, ${scheduleEvent},
          notice_at, read_at, 'schedule', NULL::jsonb, NULL::integer, NULL::jsonb,
          jsonb_build_object('revision', pending_revision, 'reason', pending_reason)
        FROM crossclause.agent_schedule
        WHERE $12::boolean AND organisation_id = $1 AND actor_id = $13 AND ${scheduleNotice}
        UNION ALL
        SELECT organisation_id, project_id, contract_id, playbook_id, risk_event_id, NULL::text, 'playbook-risk',
          risk_at, risk_read_at, 'playbook', NULL::jsonb, NULL::integer, NULL::jsonb,
          jsonb_build_object('revision', latest_revision, 'count', risk_count)
        FROM crossclause.playbook_record r
        WHERE $12::boolean AND organisation_id = $1 AND actor_id = $13 AND ${playbookNotice}
      ), filtered AS (
        SELECT project_id, contract_id, subject_id, event_id, contract.title AS contract_title,
          project.name AS project_title, author, source, occurred_at, event_type, read_at, edit_group, action_count,
          finding_reference, agent_info
        FROM candidates
        JOIN crossclause.contract AS contract USING (organisation_id, project_id, contract_id)
        JOIN crossclause.project AS project USING (organisation_id, project_id)
        WHERE organisation_id = $1 AND ($2::uuid IS NULL OR project_id = $2)
          AND (NOT $3::boolean OR read_at IS NULL) AND ($5::text[] IS NULL OR event_type = ANY($5))
      ), page AS (
        SELECT * FROM filtered
        WHERE $6::timestamptz IS NULL OR (occurred_at, project_id, contract_id, subject_id, event_id, source)
          < ($6::timestamptz, $7::uuid, $8::uuid, $9::uuid, $10::uuid, $11::text)
        ORDER BY occurred_at DESC, project_id DESC, contract_id DESC, subject_id DESC, event_id DESC, source DESC
        LIMIT $4
      )
      SELECT project_id AS "projectId", contract_id AS "contractId", subject_id AS "subjectId", event_id AS "eventId",
        contract_title AS "contractTitle", project_title AS "projectTitle", author, source, occurred_at AS at,
        event_type AS type, read_at IS NOT NULL AS read, edit_group AS "editGroup", action_count AS "actionCount",
        finding_reference AS "findingReference", CASE WHEN source = 'schedule' THEN agent_info END AS schedule,
        CASE WHEN source = 'playbook' THEN agent_info END AS playbook, unread,
        to_char(occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "cursorAt"
      FROM (SELECT count(*) FILTER (WHERE read_at IS NULL)::integer AS unread FROM filtered) AS totals
      LEFT JOIN page ON TRUE
      ORDER BY occurred_at DESC, project_id DESC, contract_id DESC, subject_id DESC, event_id DESC, source DESC
    `, [scope.organisationId, filter.projectId ?? null, filter.unreadOnly ?? false, recentNotificationLimit + 1,
      typesInScope(filter.type, filter.priority), before?.cursorAt ?? null, before?.projectId ?? null,
      before?.contractId ?? null, before?.subjectId ?? null, before?.eventId ?? null, before?.source ?? null,
      documentConversationsEnabled(), scope.actorId])
    const page = rows.filter(row => row.eventId !== null)
    const last = page.length > recentNotificationLimit ? page[recentNotificationLimit - 1] : undefined
    const next = last && [last.cursorAt, last.projectId, last.contractId, last.subjectId, last.eventId, last.source].join(",")
    const notifications: (WorkspaceNotification & { unread: number })[] = page.slice(0, recentNotificationLimit)
      .map(({ cursorAt: _cursorAt, editGroup, actionCount, findingReference, schedule, playbook, ...row }) => ({
        ...row, ...(editGroup && { editGroup }), ...(actionCount && { actionCount }), ...(findingReference && { findingReference }),
        ...(schedule && { schedule }), ...(playbook && { playbook }),
      }))
    return { notifications, unread: rows[0]?.unread ?? 0, more: next !== undefined, ...(next ? { next } : {}) }
  })
}

const editReceiptUpsert = `
  ON CONFLICT (organisation_id, project_id, contract_id, event_id, recipient_id)
  DO UPDATE SET read_through_revision = EXCLUDED.read_through_revision, read_at = clock_timestamp()
  WHERE receipt.read_through_revision < EXCLUDED.read_through_revision
`

function setEditNotificationRead(pool: Pool, scope: OrganisationScope, key: WorkspaceNotificationKey, read: boolean, observedRevision?: number) {
  const { projectId, contractId, subjectId, eventId } = key
  if (subjectId !== eventId || typeof observedRevision !== "number" || !Number.isInteger(observedRevision) ||
    observedRevision < 1 || observedRevision > 2_147_483_647) return Promise.resolve(false)
  const mutation = read
    ? `INSERT INTO crossclause.contract_edit_receipt AS receipt
         (organisation_id, project_id, contract_id, event_id, recipient_id, read_through_revision)
       SELECT organisation_id, project_id, contract_id, event_id, recipient_id, $5 FROM eligible
       ${editReceiptUpsert}`
    : `DELETE FROM crossclause.contract_edit_receipt AS receipt USING eligible
       WHERE (receipt.organisation_id, receipt.project_id, receipt.contract_id, receipt.event_id, receipt.recipient_id)
         = (eligible.organisation_id, eligible.project_id, eligible.contract_id, eligible.event_id, eligible.recipient_id)`
  return withOrganisationWrite(pool, scope, async client => {
    const { rows } = await client.query<{ found: boolean }>(`
      WITH eligible AS MATERIALIZED (
        SELECT organisation_id, project_id, contract_id, event_id, recipient_id
        FROM crossclause.contract_edit_notification
        WHERE (organisation_id, project_id, contract_id, event_id) = ($1, $2, $3, $4)
          AND $5::integer BETWEEN first_revision AND latest_revision
      ), applied AS (${mutation})
      SELECT EXISTS (SELECT FROM eligible) AS found
    `, [scope.organisationId, projectId, contractId, eventId, observedRevision])
    return rows[0].found
  })
}

export function setWorkspaceNotificationRead(pool: Pool, scope: OrganisationScope, key: WorkspaceNotificationKey,
  read: boolean, observedRevision?: number) {
  const { projectId, contractId, subjectId, eventId, source } = key
  if (![projectId, contractId, subjectId, eventId].every(validUuid) || typeof read !== "boolean") return Promise.resolve(false)
  if (source === "discussion") return setReplyNotificationRead(pool, scope, {
    projectId, contractId, noteId: subjectId, activityId: eventId,
  }, read)
  if (source === "edit") return setEditNotificationRead(pool, scope, key, read, observedRevision)
  if (source === "playbook") {
    if (!documentConversationsEnabled()) return Promise.resolve(false)
    return withOrganisationWrite(pool, scope, async client => {
      const result = await client.query(`
        UPDATE crossclause.playbook_record r
        SET risk_read_at = CASE WHEN $7::boolean THEN coalesce(risk_read_at, clock_timestamp()) END
        WHERE (organisation_id, project_id, contract_id, actor_id, playbook_id, risk_event_id) = ($1, $2, $3, $4, $5, $6)
          AND ${playbookNotice}
      `, [scope.organisationId, projectId, contractId, scope.actorId, subjectId, eventId, read])
      return result.rowCount === 1
    })
  }
  if (source === "agent" || source === "schedule") {
    if (!documentConversationsEnabled()) return Promise.resolve(false)
    return withOrganisationWrite(pool, scope, async client => {
      // Match the exact occurrence so an old tab cannot acknowledge the next request.
      const [table, identifiers, visible] = source === "schedule"
        ? ["agent_schedule", "schedule_id, pending_id", scheduleNotice]
        : ["background_task", "conversation_id, job_id", "notice_at IS NOT NULL"]
      const result = await client.query(`
        UPDATE crossclause.${table}
        SET read_at = CASE WHEN $7::boolean THEN coalesce(read_at, clock_timestamp()) END
        WHERE (organisation_id, project_id, contract_id, actor_id, ${identifiers}) = ($1, $2, $3, $4, $5, $6)
          AND ${visible}
      `, [scope.organisationId, projectId, contractId, scope.actorId, subjectId, eventId, read])
      return result.rowCount === 1
    })
  }
  const sources = {
    check: { receipt: "integrity_run_receipt", notification: "integrity_run_notification", recordId: "run_id", eventColumn: "run_id" },
    review: { receipt: "snapshot_review_receipt", notification: "snapshot_review_notification", recordId: "revision", eventColumn: "snapshot_id" },
    finding: { receipt: "integrity_assignment_receipt", notification: "integrity_assignment_notification",
      recordId: "notification_id", eventColumn: "notification_id" },
  } as const
  if (source !== "check" && source !== "review" && source !== "finding") return Promise.resolve(false)
  const { receipt, notification, recordId, eventColumn } = sources[source]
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
    if (documentConversationsEnabled()) {
      await client.query(`
        UPDATE crossclause.background_task SET read_at = clock_timestamp()
        WHERE organisation_id = $1 AND ($2::uuid IS NULL OR project_id = $2)
          AND ($3::text[] IS NULL OR ${agentEvent} = ANY($3))
          AND actor_id = $4 AND notice_at IS NOT NULL AND read_at IS NULL
      `, [...values, scope.actorId])
      await client.query(`
        UPDATE crossclause.agent_schedule SET read_at = clock_timestamp()
        WHERE organisation_id = $1 AND ($2::uuid IS NULL OR project_id = $2)
          AND ($3::text[] IS NULL OR ${scheduleEvent} = ANY($3))
          AND actor_id = $4 AND ${scheduleNotice} AND read_at IS NULL
      `, [...values, scope.actorId])
      await client.query(`
        UPDATE crossclause.playbook_record r SET risk_read_at = clock_timestamp()
        WHERE organisation_id = $1 AND ($2::uuid IS NULL OR project_id = $2)
          AND ($3::text[] IS NULL OR 'playbook-risk' = ANY($3))
          AND actor_id = $4 AND ${playbookNotice} AND risk_read_at IS NULL
      `, [...values, scope.actorId])
    }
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
    await client.query(`
      INSERT INTO crossclause.integrity_assignment_receipt (organisation_id, project_id, contract_id, notification_id, recipient_id)
      SELECT organisation_id, project_id, contract_id, notification_id, recipient_id
      FROM crossclause.integrity_assignment_notification
      WHERE organisation_id = $1 AND ($2::uuid IS NULL OR project_id = $2)
        AND ($3::text[] IS NULL OR event_type = ANY($3))
      ON CONFLICT DO NOTHING
    `, values)
    await client.query(`
      INSERT INTO crossclause.contract_edit_receipt AS receipt
        (organisation_id, project_id, contract_id, event_id, recipient_id, read_through_revision)
      SELECT organisation_id, project_id, contract_id, event_id, recipient_id, latest_revision
      FROM crossclause.contract_edit_notification
      WHERE organisation_id = $1 AND ($2::uuid IS NULL OR project_id = $2)
        AND ($3::text[] IS NULL OR event_type = ANY($3))
      ${editReceiptUpsert}
    `, values)
    return true
  })
}
