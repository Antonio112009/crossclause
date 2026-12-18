// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { validSnapshotName } from "../lib/snapshots.ts"
import { readTextVariableValue } from "../lib/text-variables.ts"
import type { ContractScope } from "./contracts.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite } from "./organisations.ts"

type DisplayLabel = { snapshotId: string; version: number; label: string; author: string; recordedAt: Date }
const editableSnapshot = `
  SELECT name FROM crossclause.contract_snapshot
  WHERE (organisation_id, project_id, contract_id, snapshot_id) = ($1, $2, $3, $4)
    AND crossclause.can_edit_project($1, $2)
`
const currentLabel = `
  SELECT coalesce(latest.version, 0) AS version, coalesce(latest.label, snapshot.name) AS label
  FROM (${editableSnapshot}) AS snapshot
  LEFT JOIN LATERAL (
    SELECT version, label FROM crossclause.snapshot_display_label
    WHERE (organisation_id, project_id, contract_id, snapshot_id) = ($1, $2, $3, $4)
    ORDER BY version DESC LIMIT 1
  ) AS latest ON true
`

export function listSnapshotDisplayLabels(pool: Pool, scope: ContractScope) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<DisplayLabel>(`
      SELECT snapshot_id AS "snapshotId", version, label, author_name AS author, recorded_at AS "recordedAt"
      FROM crossclause.snapshot_display_label WHERE (organisation_id, project_id, contract_id) = ($1, $2, $3)
      ORDER BY snapshot_id, version DESC
    `, [scope.organisationId, scope.projectId, scope.contractId])
    return Map.groupBy(rows, item => item.snapshotId)
  })
}

export type SnapshotLabelOption = { id: string; label: string; revision: number }

export function listInsertableSnapshotLabels(pool: Pool, scope: ContractScope) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<SnapshotLabelOption | { id: null; label: null; revision: null }>(`
      SELECT snapshot.snapshot_id AS id, coalesce(latest.label, snapshot.name) AS label, snapshot.revision
      FROM crossclause.contract AS contract
      LEFT JOIN crossclause.contract_snapshot AS snapshot
        ON (snapshot.organisation_id, snapshot.project_id, snapshot.contract_id) =
          (contract.organisation_id, contract.project_id, contract.contract_id)
      LEFT JOIN LATERAL (
        SELECT label FROM crossclause.snapshot_display_label
        WHERE (organisation_id, project_id, contract_id, snapshot_id) = ($1, $2, $3, snapshot.snapshot_id)
        ORDER BY version DESC LIMIT 1
      ) AS latest ON true
      WHERE (contract.organisation_id, contract.project_id, contract.contract_id) = ($1, $2, $3)
        AND crossclause.can_edit_project($1, $2)
      ORDER BY snapshot.named_at DESC, snapshot.snapshot_id
    `, [scope.organisationId, scope.projectId, scope.contractId])
    if (!rows.length) return null
    return rows.filter((option): option is SnapshotLabelOption =>
      option.id !== null && readTextVariableValue(option.label) === option.label)
  })
}

export async function saveSnapshotDisplayLabel(pool: Pool, scope: ContractScope, input: {
  snapshotId: string; requestId: string; base: number; label: string
}) {
  const { snapshotId, requestId, base, label } = input
  if (!validSnapshotName(label) || label.includes("\0")) return "invalid"
  if (!validUuid(snapshotId) || !validUuid(requestId) || !Number.isInteger(base) ||
    base < 0 || base >= 2_147_483_647) return "unavailable"
  const values = [scope.organisationId, scope.projectId, scope.contractId, snapshotId, base, requestId, label, scope.actorId]
  return withOrganisationWrite(pool, scope, async client => {
    const inserted = await client.query(`
      INSERT INTO crossclause.snapshot_display_label
        (organisation_id, project_id, contract_id, snapshot_id, version, request_id, label, recorded_by, author_name)
      SELECT $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::integer + 1, $6::uuid, $7::text, actor.account_id, actor.display_name
      FROM crossclause.account AS actor CROSS JOIN (${currentLabel}) AS current
      WHERE actor.account_id = $8 AND current.version = $5 AND current.label <> $7
      ON CONFLICT DO NOTHING
    `, values)
    if (inserted.rowCount) return "saved"
    const { rows } = await client.query<{ permitted: boolean; exactRetry: boolean; unchanged: boolean }>(`
      SELECT EXISTS (${editableSnapshot}) AS permitted,
        EXISTS (
          SELECT FROM crossclause.snapshot_display_label
          WHERE (organisation_id, project_id, contract_id, snapshot_id) = ($1, $2, $3, $4)
            AND version = $5::integer + 1 AND request_id = $6 AND label = $7 AND recorded_by = $8
        ) AS "exactRetry",
        EXISTS (SELECT FROM (${currentLabel}) AS current WHERE current.version = $5 AND current.label = $7) AS unchanged
    `, values)
    if (!rows[0].permitted) return "unavailable"
    return rows[0].exactRetry || rows[0].unchanged ? "saved" : "conflict"
  })
}
