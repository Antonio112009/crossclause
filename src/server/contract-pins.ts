// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import type { ContractScope } from "./contracts.ts"
import type { ProjectScope } from "./projects.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite } from "./organisations.ts"

export function listPinnedContractIds(pool: Pool, scope: ProjectScope) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<{ id: string }>(`
      SELECT contract_id AS id FROM crossclause.contract
      WHERE organisation_id = $1 AND project_id = $2 AND project_pinned
    `, [scope.organisationId, scope.projectId])
    return rows.map(row => row.id)
  })
}

export async function setContractPin(pool: Pool, scope: ContractScope, pinned: boolean) {
  if (!validUuid(scope.contractId) || typeof pinned !== "boolean") return "unavailable"
  return withOrganisationWrite(pool, scope, async client => {
    const keys = [scope.organisationId, scope.projectId, scope.contractId]
    const updated = await client.query(`
      UPDATE crossclause.contract SET project_pinned = $4
      WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3
        AND project_pinned <> $4
        AND crossclause.can_edit_project(organisation_id, project_id)
    `, [...keys, pinned])
    if (updated.rowCount === 1) return "saved"

    const { rows } = await client.query<{ pinned: boolean }>(`
      SELECT project_pinned AS pinned FROM crossclause.contract
      WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3
        AND crossclause.can_edit_project(organisation_id, project_id)
    `, keys)
    return rows[0]?.pinned === pinned ? "saved" : "unavailable"
  })
}
