// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { validNoteReaction, type NoteReaction } from "../lib/clause-notes.ts"
import type { ContractScope } from "./contracts.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite } from "./organisations.ts"

export type ClauseReaction = {
  noteId: string; kind: NoteReaction; author: string; mine: boolean; createdAt: Date
}

export function listClauseReactions(pool: Pool, scope: ContractScope) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<ClauseReaction>(`
      SELECT note_id AS "noteId", kind, author_name AS author, author_id = $4 AS mine, created_at AS "createdAt"
      FROM crossclause.clause_note_reaction
      WHERE (organisation_id, project_id, contract_id) = ($1, $2, $3)
      ORDER BY created_at, author_id, kind
    `, [scope.organisationId, scope.projectId, scope.contractId, scope.actorId])
    return rows
  })
}

export function setClauseReaction(pool: Pool, scope: ContractScope, input: { noteId: string; kind: NoteReaction; active: boolean }) {
  const { noteId, kind, active } = input
  if (!validUuid(noteId) || !validNoteReaction(kind) || typeof active !== "boolean") return Promise.resolve(null)
  const { organisationId, projectId, contractId, actorId } = scope
  const keys = [organisationId, projectId, contractId, noteId, actorId, kind]
  return withOrganisationWrite(pool, scope, async client => {
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
      ["crossclause.note-reaction/" + keys.join("/").toLowerCase()])
    const note = await client.query(`
      SELECT FROM crossclause.clause_note
      WHERE (organisation_id, project_id, contract_id, note_id) = ($1, $2, $3, $4)
        AND crossclause.project_is_active($1, $2)
    `, keys.slice(0, 4))
    if (note.rowCount !== 1) return null

    if (active) {
      await client.query(`
        INSERT INTO crossclause.clause_note_reaction
          (organisation_id, project_id, contract_id, note_id, author_id, kind, author_name)
        SELECT $1::uuid, $2::uuid, $3::uuid, $4::uuid, actor.account_id, $6, actor.display_name
        FROM crossclause.account AS actor WHERE actor.account_id = $5
        ON CONFLICT DO NOTHING
      `, keys)
    } else {
      await client.query(`
        DELETE FROM crossclause.clause_note_reaction
        WHERE (organisation_id, project_id, contract_id, note_id, author_id, kind) = ($1, $2, $3, $4, $5, $6)
      `, keys)
    }
    return "saved" as const
  })
}
