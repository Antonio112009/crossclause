// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { noteText, validNoteReason, type ClauseNoteRange, type ClauseNoteSelection, type NoteReason } from "../lib/clause-notes.ts"
import { isClauseId, readClauseNoteSelection, readDraft, type ClauseId } from "../lib/contract.ts"
import type { ContractScope } from "./contracts.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite } from "./organisations.ts"

export type ClauseNote = {
  id: string
  clause: ClauseId
  revision: number
  reason: NoteReason
  body: string
  author: string
  selection: ClauseNoteSelection | null
  createdAt: Date
}

type ActivityKind = "reply" | "resolve" | "reopen" | "assign" | "unassign"

export type ClauseActivity = {
  id: string
  kind: ActivityKind
  body: string | null
  author: string
  mention: string | null
  assignee: DiscussionColleague | null
  createdAt: string
}

export type ClauseDiscussion = ClauseNote & { activity: ClauseActivity[] }

export type ClauseActivityInput =
  | { id: string; noteId: string; kind: "reply"; body: string; mentionId?: string }
  | { id: string; noteId: string; kind: "assign"; assigneeId: string }
  | { id: string; noteId: string; kind: "resolve" | "reopen" | "unassign" }

export type DiscussionColleague = { id: string; name: string }

export function listDiscussionColleagues(pool: Pool, scope: ContractScope) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<DiscussionColleague>(`
      SELECT account_id AS id, display_name AS name FROM crossclause.discussion_colleagues($1, $2)
      WHERE crossclause.can_discuss_contract($1, $2, $3)
      ORDER BY display_name, account_id
    `, [scope.organisationId, scope.projectId, scope.contractId])
    return rows
  })
}

const projection = `note_id AS id, clause_id AS clause, anchor_revision AS revision,
  reason, body, author_name AS author, created_at AS "createdAt",
  CASE WHEN selection_start IS NULL THEN NULL ELSE
    jsonb_build_object('from', selection_start, 'to', selection_end, 'quote', selection_quote) END AS selection`

export function readClauseNote(pool: Pool, scope: ContractScope, noteId: string) {
  if (!validUuid(noteId)) return Promise.resolve(null)
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<ClauseNote>(`
      SELECT ${projection} FROM crossclause.clause_note
      WHERE (organisation_id, project_id, contract_id, note_id) = ($1, $2, $3, $4)
    `, [scope.organisationId, scope.projectId, scope.contractId, noteId])
    return rows[0] ?? null
  })
}

export function listContractNotes(pool: Pool, scope: ContractScope) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<ClauseDiscussion>(`
      SELECT ${projection}, COALESCE((
        SELECT jsonb_agg(jsonb_build_object(
          'id', event.activity_id, 'kind', event.kind, 'body', event.body,
          'author', event.author_name, 'mention', event.mention_name, 'createdAt', event.created_at,
          'assignee', CASE WHEN event.assignee_id IS NULL THEN NULL ELSE
            jsonb_build_object('id', event.assignee_id, 'name', event.assignee_name) END
        ) ORDER BY event.position)
        FROM crossclause.clause_note_activity AS event
        WHERE (event.organisation_id, event.project_id, event.contract_id, event.note_id)
          = (note.organisation_id, note.project_id, note.contract_id, note.note_id)
          AND event.applied
      ), '[]'::jsonb) AS activity
      FROM crossclause.clause_note AS note
      WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3
      ORDER BY created_at DESC, note_id
    `, [scope.organisationId, scope.projectId, scope.contractId])
    return rows
  })
}

export function listNotesOnRemovedClauses(pool: Pool, scope: ContractScope, revision: number) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<Pick<ClauseNote, "id" | "clause" | "revision" | "reason" | "author"> & { hasSelection: boolean }>(`
      SELECT note.note_id AS id, note.clause_id AS clause, note.anchor_revision AS revision,
        note.reason, note.author_name AS author, note.selection_start IS NOT NULL AS "hasSelection"
      FROM crossclause.clause_note AS note
      JOIN crossclause.contract_revision AS reviewed USING (organisation_id, project_id, contract_id)
      WHERE (note.organisation_id, note.project_id, note.contract_id, reviewed.revision) = ($1, $2, $3, $4)
        AND note.anchor_revision <= reviewed.revision AND NOT ((reviewed.draft -> 'clauses') ? note.clause_id)
      ORDER BY note.anchor_revision DESC, note.created_at DESC, note.note_id
    `, [scope.organisationId, scope.projectId, scope.contractId, revision])
    return rows
  })
}

export async function createClauseNote(pool: Pool, scope: ContractScope,
  input: { id: string; revision: number; clause: ClauseId; reason: NoteReason; body: string; range?: ClauseNoteRange }) {
  const body = noteText(input.body)
  if (!body || !validNoteReason(input.reason) || !isClauseId(input.clause) || !validUuid(input.id) ||
    !Number.isInteger(input.revision) || input.revision < 1 || input.revision > 2_147_483_647) return null

  return withOrganisationWrite(pool, scope, async client => {
    const scopeKeys = [scope.organisationId, scope.projectId, scope.contractId]
    let selection: ClauseNoteSelection | null = null
    if (input.range) {
      const { rows: [source] } = await client.query<{ draft: unknown }>(`
        SELECT draft FROM crossclause.contract_revision
        WHERE (organisation_id, project_id, contract_id, revision) = ($1, $2, $3, $4)
          AND crossclause.can_discuss_contract($1, $2, $3)
      `, [...scopeKeys, input.revision])
      selection = source ? readClauseNoteSelection(readDraft(JSON.stringify(source.draft)), input.clause, input.range) : null
      if (!selection) return null
    }
    const keys = [...scopeKeys, input.id, input.revision, input.clause, input.reason, body, scope.actorId,
      selection?.from ?? null, selection?.to ?? null, selection?.quote ?? null]
    const result = await client.query<ClauseNote>(`
      INSERT INTO crossclause.clause_note (organisation_id, project_id, contract_id, note_id, anchor_revision,
        clause_id, reason, body, author_id, author_name, selection_start, selection_end, selection_quote)
      SELECT $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::integer, $6, $7, $8, actor.account_id, actor.display_name,
        $10::integer, $11::integer, $12::text
      FROM crossclause.account AS actor
      WHERE actor.account_id = $9 AND crossclause.can_discuss_contract($1, $2, $3)
        AND crossclause.project_is_active($1, $2) AND EXISTS (
        SELECT FROM crossclause.contract_revision
        WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3 AND revision = $5
          AND (draft -> 'clauses') ? $6
      )
      ON CONFLICT DO NOTHING
      RETURNING ${projection}
    `, keys)
    if (result.rows[0]) return result.rows[0]

    const previous = await client.query<ClauseNote>(`
      SELECT ${projection} FROM crossclause.clause_note
      WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3 AND note_id = $4
        AND anchor_revision = $5 AND clause_id = $6 AND reason = $7 AND body = $8 AND author_id = $9
        AND selection_start IS NOT DISTINCT FROM $10 AND selection_end IS NOT DISTINCT FROM $11
        AND selection_quote IS NOT DISTINCT FROM $12
    `, keys)
    return previous.rows[0] ?? null
  })
}

export async function recordClauseActivity(pool: Pool, scope: ContractScope, input: ClauseActivityInput) {
  if (!validUuid(input.noteId) || !validUuid(input.id)) return null
  const { kind } = input
  if (kind !== "reply" && kind !== "resolve" && kind !== "reopen" && kind !== "assign" && kind !== "unassign") return null
  const body = kind === "reply" ? noteText(input.body) : null
  const mentionId = kind === "reply" ? input.mentionId?.toLowerCase() ?? null : null
  if (kind === "reply" && (!body || (mentionId !== null && !validUuid(mentionId)))) return null
  if (kind === "assign" && !validUuid(input.assigneeId)) return null
  const assigneeId = kind === "assign" ? input.assigneeId.toLowerCase() : null
  const keys = [scope.organisationId, scope.projectId, scope.contractId, input.noteId]

  return withOrganisationWrite(pool, scope, async client => {
    const note = await client.query(`
      SELECT FROM crossclause.clause_note
      WHERE (organisation_id, project_id, contract_id, note_id) = ($1, $2, $3, $4)
    `, keys)
    if (!note.rowCount) return null

    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
      ["crossclause.note-activity/" + keys.join("/").toLowerCase()])
    const { rows: [previous] } = await client.query<{
      kind: ActivityKind; body: string | null; mention_id: string | null; assignee_id: string | null; author_id: string; applied: boolean
    }>(`
      SELECT kind, body, mention_id, assignee_id, author_id, applied FROM crossclause.clause_note_activity
      WHERE (organisation_id, project_id, contract_id, note_id, activity_id) = ($1, $2, $3, $4, $5)
    `, [...keys, input.id])
    if (previous) {
      if (previous.kind !== kind || previous.body !== body || previous.mention_id !== mentionId ||
        previous.assignee_id !== assigneeId || previous.author_id !== scope.actorId.toLowerCase()) return null
      return previous.applied ? "recorded" : "unchanged"
    }

    const { rows: [head] } = await client.query<{ position: number; resolved: boolean; assignee: string | null }>(`
      SELECT COALESCE(max(position), 0) AS position, COALESCE((
        SELECT kind = 'resolve' FROM crossclause.clause_note_activity
        WHERE (organisation_id, project_id, contract_id, note_id) = ($1, $2, $3, $4)
          AND kind IN ('resolve', 'reopen') AND applied
        ORDER BY position DESC LIMIT 1
      ), false) AS resolved, (
        SELECT assignee_id FROM crossclause.clause_note_activity
        WHERE (organisation_id, project_id, contract_id, note_id) = ($1, $2, $3, $4)
          AND kind IN ('assign', 'unassign') AND applied
        ORDER BY position DESC LIMIT 1
      ) AS assignee
      FROM crossclause.clause_note_activity
      WHERE (organisation_id, project_id, contract_id, note_id) = ($1, $2, $3, $4)
    `, keys)
    const applied = kind === "assign" || kind === "unassign" ? assigneeId !== head.assignee :
      kind === "reply" || (kind === "resolve") !== head.resolved
    const saved = await client.query(`
      INSERT INTO crossclause.clause_note_activity (organisation_id, project_id, contract_id, note_id, activity_id,
        position, kind, body, applied, author_id, author_name, mention_id, mention_name, assignee_id, assignee_name)
      SELECT $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6, $7, $8, $9,
        actor.account_id, actor.display_name, colleague.account_id, colleague.display_name,
        assignee.account_id, assignee.display_name
      FROM crossclause.account AS actor
      LEFT JOIN LATERAL (
        SELECT account_id, display_name FROM crossclause.discussion_colleagues($1, $2) WHERE account_id = $11::uuid
      ) AS colleague ON $11::uuid IS NOT NULL
      LEFT JOIN LATERAL (
        SELECT account_id, display_name FROM crossclause.discussion_colleagues($1, $2) WHERE account_id = $12::uuid
        UNION ALL
        SELECT actor.account_id, actor.display_name WHERE actor.account_id = $12::uuid
      ) AS assignee ON $12::uuid IS NOT NULL
      WHERE actor.account_id = $10 AND crossclause.can_discuss_contract($1, $2, $3)
        AND crossclause.project_is_active($1, $2) AND ($11::uuid IS NULL OR colleague.account_id IS NOT NULL)
        AND ($12::uuid IS NULL OR assignee.account_id IS NOT NULL)
    `, [...keys, input.id, head.position + 1, kind, body, applied, scope.actorId, mentionId, assigneeId])
    if (saved.rowCount !== 1) return null
    return applied ? "recorded" : "unchanged"
  })
}
