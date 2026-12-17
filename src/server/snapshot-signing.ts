// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { noteText } from "../lib/clause-notes.ts"
import type { ContractScope } from "./contracts.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite } from "./organisations.ts"

export type SigningDeclaration = {
  id: string
  snapshot: string
  signedOn: string
  explanation: string
  author: string
  declaredAt: Date
}

type DeclarationInput = {
  id: string
  snapshot: string
  corrects: string | null
  signedOn: string
  explanation: string
}

export function signingDate(value: unknown) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith("0000")) return null
  const date = new Date(value)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? value : null
}

export function listSigningDeclarations(pool: Pool, scope: ContractScope) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<SigningDeclaration>(`
      SELECT declaration_id AS id, snapshot_id AS snapshot, to_char(signed_on, 'YYYY-MM-DD') AS "signedOn",
        explanation, author_name AS author, declared_at AS "declaredAt"
      FROM crossclause.snapshot_signing_declaration
      WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3
      ORDER BY position DESC
    `, [scope.organisationId, scope.projectId, scope.contractId])
    return Map.groupBy(rows, item => item.snapshot)
  })
}

export async function recordSigningDeclaration(pool: Pool, scope: ContractScope, input: DeclarationInput) {
  const signedOn = signingDate(input.signedOn)
  const explanation = noteText(input.explanation)
  if (!signedOn || !explanation || !validUuid(input.snapshot) || !validUuid(input.id) ||
    (input.corrects !== null && (!validUuid(input.corrects) || input.corrects.toLowerCase() === input.id.toLowerCase()))) return "unavailable"

  const { organisationId, projectId, contractId, actorId } = scope
  const snapshot = [organisationId, projectId, contractId, input.snapshot]
  return withOrganisationWrite(pool, scope, async client => {
    const available = await client.query(`
      SELECT FROM crossclause.contract_snapshot
      WHERE (organisation_id, project_id, contract_id, snapshot_id) = ($1, $2, $3, $4)
        AND crossclause.can_edit_project($1, $2)
    `, snapshot)
    if (!available.rowCount) return "unavailable"

    const values = [...snapshot, input.id, input.corrects, signedOn, explanation, actorId]
    const inserted = await client.query(`
      INSERT INTO crossclause.snapshot_signing_declaration (organisation_id, project_id, contract_id,
        snapshot_id, declaration_id, corrects_id, signed_on, explanation, declared_by, author_name)
      SELECT $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::uuid, $7::date, $8, actor.account_id, actor.display_name
      FROM crossclause.account AS actor
      WHERE actor.account_id = $9 AND ($6::uuid IS NULL OR EXISTS (
        SELECT FROM crossclause.snapshot_signing_declaration
        WHERE (organisation_id, project_id, contract_id, snapshot_id, declaration_id) = ($1, $2, $3, $4, $6)
      ))
      ON CONFLICT DO NOTHING
    `, values)
    if (inserted.rowCount) return "saved"

    const prior = await client.query(`
      SELECT FROM crossclause.snapshot_signing_declaration
      WHERE (organisation_id, project_id, contract_id, snapshot_id, declaration_id) = ($1, $2, $3, $4, $5)
        AND corrects_id IS NOT DISTINCT FROM $6::uuid AND signed_on = $7 AND explanation = $8 AND declared_by = $9
    `, values)
    return prior.rowCount ? "saved" : "conflict"
  })
}
