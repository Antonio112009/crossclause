// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { noteText, validNoteReason, type NoteReason } from "../lib/clause-notes.ts"
import { isClauseId, type ClauseId } from "../lib/contract.ts"
import type { ContractScope } from "./contracts.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite } from "./organisations.ts"

export type ClauseNote = {
  id: string
  clause: ClauseId
  revision: number
  reason: NoteReason
  body: string
  author: string
  createdAt: Date
}

const projection = `note_id AS id, clause_id AS clause, anchor_revision AS revision,
  reason, body, author_name AS author, created_at AS "createdAt"`

export function listContractNotes(pool: Pool, scope: ContractScope) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<ClauseNote>(`
      SELECT ${projection} FROM crossclause.clause_note
      WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3
      ORDER BY created_at DESC, note_id
    `, [scope.organisationId, scope.projectId, scope.contractId])
    return rows
  })
}

export async function createClauseNote(pool: Pool, scope: ContractScope,
  input: { id: string; revision: number; clause: ClauseId; reason: NoteReason; body: string }) {
  const body = noteText(input.body)
  if (!body || !validNoteReason(input.reason) || !isClauseId(input.clause) || !validUuid(input.id) ||
    !Number.isInteger(input.revision) || input.revision < 1 || input.revision > 2_147_483_647) return null

  const keys = [scope.organisationId, scope.projectId, scope.contractId, input.id, input.revision,
    input.clause, input.reason, body, scope.actorId]
  return withOrganisationWrite(pool, scope, async client => {
    const result = await client.query<ClauseNote>(`
      INSERT INTO crossclause.clause_note (organisation_id, project_id, contract_id, note_id, anchor_revision,
        clause_id, reason, body, author_id, author_name)
      SELECT $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::integer, $6, $7, $8, actor.account_id, actor.display_name
      FROM crossclause.account AS actor
      WHERE actor.account_id = $9 AND crossclause.can_discuss_contract($1, $2, $3) AND EXISTS (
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
    `, keys)
    return previous.rows[0] ?? null
  })
}
