// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { validSnapshotName } from "../lib/snapshots.ts"
import { readContract, saveContract, type ContractScope, type SaveResult } from "./contracts.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite } from "./organisations.ts"

type Snapshot = { id: string; name: string; revision: number; namedAt: Date }

export function listContractSnapshots(pool: Pool, scope: ContractScope): Promise<Snapshot[]> {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<Snapshot>(`
      SELECT snapshot_id AS id, name, revision, named_at AS "namedAt"
      FROM crossclause.contract_snapshot
      WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3
      ORDER BY named_at DESC, snapshot_id
    `, [scope.organisationId, scope.projectId, scope.contractId])
    return rows
  })
}

export function readContractSnapshot(pool: Pool, scope: ContractScope, snapshotId: string): Promise<Snapshot | null> {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<Snapshot>(`
      SELECT snapshot_id AS id, name, revision, named_at AS "namedAt"
      FROM crossclause.contract_snapshot
      WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3 AND snapshot_id = $4
    `, [scope.organisationId, scope.projectId, scope.contractId, snapshotId])
    return rows[0] ?? null
  })
}

export async function nameContractSnapshot(pool: Pool, scope: ContractScope, input: { id: string; revision: number; name: string }) {
  const name = input.name.trim()
  if (!validUuid(input.id) || !validSnapshotName(name) || name.includes("\0") ||
    !Number.isInteger(input.revision) || input.revision < 1 || input.revision > 2_147_483_647) return null
  const { organisationId, projectId, contractId, actorId } = scope
  const keys = [organisationId, projectId, contractId, input.id, input.revision, actorId, name]
  return withOrganisationWrite(pool, scope, async client => {
    const result = await client.query<Snapshot>(`
      INSERT INTO crossclause.contract_snapshot (organisation_id, project_id, contract_id, snapshot_id, revision, named_by, name)
      SELECT $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::integer, $6::uuid, $7
      WHERE crossclause.can_edit_project($1, $2) AND EXISTS (
        SELECT FROM crossclause.contract_revision
        WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3 AND revision = $5
      )
      ON CONFLICT DO NOTHING
      RETURNING snapshot_id AS id, name, revision, named_at AS "namedAt"
    `, keys)
    if (result.rows[0]) return result.rows[0]

    const previous = await client.query<Snapshot>(`
      SELECT snapshot_id AS id, name, revision, named_at AS "namedAt" FROM crossclause.contract_snapshot
      WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3 AND snapshot_id = $4
        AND revision = $5 AND named_by = $6 AND name = $7 AND crossclause.can_edit_project($1, $2)
    `, keys)
    return previous.rows[0] ?? null
  })
}

export async function restoreContractSnapshot(pool: Pool, scope: ContractScope, snapshotId: string, input: {
  requestId: string; base: number
}): Promise<SaveResult> {
  if (!validUuid(snapshotId)) return { status: "unavailable" }
  const snapshot = await readContractSnapshot(pool, scope, snapshotId)
  if (!snapshot) return { status: "unavailable" }
  const source = await readContract(pool, scope, snapshot.revision)
  if (!source?.canEdit) return { status: "unavailable" }
  return saveContract(pool, scope, { ...input, draft: source.draft }, { kind: "restore", revision: snapshot.revision })
}
