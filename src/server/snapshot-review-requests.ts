// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { noteText } from "../lib/clause-notes.ts"
import { integrityRulesVersion } from "../lib/draft-integrity.ts"
import { readSnapshotIntegrity } from "./snapshot-integrity.ts"
import type { ContractScope } from "./contracts.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite } from "./organisations.ts"

export type SnapshotReviewRequest = {
  snapshotId: string; revision: number; author: string; submittedAt: Date
  submittedByViewer: boolean; canDecide: boolean
  decidedAt: Date | null; decidedBy: string | null; reason: string | null
  outcome: "returned" | "approved" | null; rulesVersion: number | null
}

const mayDecide = `crossclause.project_is_active(request.organisation_id, request.project_id)
  AND crossclause.can_discuss_contract(request.organisation_id, request.project_id, request.contract_id)
  AND EXISTS (
    SELECT FROM crossclause.membership AS reviewer
    WHERE reviewer.organisation_id = request.organisation_id AND reviewer.account_id = $4
      AND reviewer.permission_role IN ('owner', 'reviewer') AND reviewer.revoked_at IS NULL
  )`

export function listSnapshotReviewRequests(pool: Pool, scope: ContractScope) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<SnapshotReviewRequest>(`
      SELECT request.snapshot_id AS "snapshotId", request.revision, request.author_name AS author,
        request.submitted_at AS "submittedAt", request.author_id = $4::uuid AS "submittedByViewer",
        (${mayDecide}) AS "canDecide", decision.returned_at AS "decidedAt", decision.author_name AS "decidedBy",
        decision.reason, decision.outcome, decision.rules_version AS "rulesVersion"
      FROM crossclause.snapshot_review_request AS request LEFT JOIN crossclause.snapshot_review_return AS decision
        USING (organisation_id, project_id, contract_id, revision)
      WHERE request.organisation_id = $1 AND request.project_id = $2 AND request.contract_id = $3
      ORDER BY request.revision DESC
    `, [scope.organisationId, scope.projectId, scope.contractId, scope.actorId])
    return new Map(rows.map(row => [row.revision, row]))
  })
}

export async function submitSnapshotForReview(pool: Pool, scope: ContractScope, snapshotId: string) {
  if (!validUuid(snapshotId)) return null
  const keys = [scope.organisationId, scope.projectId, scope.contractId, snapshotId, scope.actorId]
  return withOrganisationWrite(pool, scope, async client => {
    const result = await client.query<{ snapshotId: string }>(`
      INSERT INTO crossclause.snapshot_review_request
        (organisation_id, project_id, contract_id, revision, snapshot_id, author_id, author_name)
      SELECT s.organisation_id, s.project_id, s.contract_id, s.revision, s.snapshot_id, actor.account_id, actor.display_name
      FROM crossclause.contract_snapshot AS s CROSS JOIN crossclause.account AS actor
      WHERE s.organisation_id = $1 AND s.project_id = $2 AND s.contract_id = $3 AND s.snapshot_id = $4
        AND actor.account_id = $5 AND actor.auth_user_id = $5
        AND crossclause.can_edit_project(s.organisation_id, s.project_id)
      ON CONFLICT (organisation_id, project_id, contract_id, revision) DO NOTHING
      RETURNING snapshot_id AS "snapshotId"
    `, keys)
    if (result.rows[0]) return result.rows[0]

    const submitted = await client.query<{ snapshotId: string }>(`
      SELECT request.snapshot_id AS "snapshotId"
      FROM crossclause.contract_snapshot AS s JOIN crossclause.snapshot_review_request AS request
        USING (organisation_id, project_id, contract_id, revision)
      WHERE s.organisation_id = $1 AND s.project_id = $2 AND s.contract_id = $3 AND s.snapshot_id = $4
        AND crossclause.can_edit_project(s.organisation_id, s.project_id)
    `, keys.slice(0, 4))
    return submitted.rows[0] ?? null
  })
}

export async function returnSnapshotForRevision(pool: Pool, scope: ContractScope, snapshotId: string, value: unknown) {
  const reason = noteText(value)
  if (!validUuid(snapshotId) || !reason) return "unavailable"
  return recordSnapshotDecision(pool, scope, snapshotId, reason, "returned", null)
}

export async function approveSnapshot(pool: Pool, scope: ContractScope, snapshotId: string, value: unknown) {
  const reason = noteText(value)
  if (!validUuid(snapshotId) || !reason) return "unavailable"
  const report = await readSnapshotIntegrity(pool, scope, snapshotId)
  if (!report?.canDecide) return "unavailable"
  if (report.findings.length) return "findings"
  return recordSnapshotDecision(pool, scope, snapshotId, reason, "approved", integrityRulesVersion)
}

function recordSnapshotDecision(pool: Pool, scope: ContractScope, snapshotId: string, reason: string,
  outcome: "returned" | "approved", rulesVersion: number | null) {
  const keys = [scope.organisationId, scope.projectId, scope.contractId, scope.actorId, snapshotId, reason, outcome, rulesVersion]
  return withOrganisationWrite(pool, scope, async client => {
    const result = await client.query(`
      INSERT INTO crossclause.snapshot_review_return
        (organisation_id, project_id, contract_id, revision, author_id, author_name, reason, outcome, rules_version)
      SELECT request.organisation_id, request.project_id, request.contract_id, request.revision,
        actor.account_id, actor.display_name, $6, $7, $8
      FROM crossclause.snapshot_review_request AS request CROSS JOIN crossclause.account AS actor
      WHERE request.organisation_id = $1 AND request.project_id = $2 AND request.contract_id = $3 AND request.snapshot_id = $5
        AND actor.account_id = $4 AND actor.auth_user_id = $4 AND ${mayDecide}
      ON CONFLICT (organisation_id, project_id, contract_id, revision) DO NOTHING
      RETURNING revision
    `, keys)
    if (result.rowCount) return "saved"

    const previous = await client.query<{ exact: boolean }>(`
      SELECT (decision.author_id = $4 AND decision.reason = $6 AND decision.outcome = $7
        AND decision.rules_version IS NOT DISTINCT FROM $8) AS exact
      FROM crossclause.snapshot_review_request AS request JOIN crossclause.snapshot_review_return AS decision
        USING (organisation_id, project_id, contract_id, revision)
      WHERE request.organisation_id = $1 AND request.project_id = $2 AND request.contract_id = $3
        AND request.snapshot_id = $5 AND ${mayDecide}
    `, keys)
    if (!previous.rows[0]) return "unavailable"
    return previous.rows[0].exact ? "saved" : "conflict"
  })
}
