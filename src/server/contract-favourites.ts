// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import type { ContractScope } from "./contracts.ts"
import type { ProjectScope } from "./projects.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite } from "./organisations.ts"

export function listFavouriteContractIds(pool: Pool, scope: ProjectScope) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<{ id: string }>(`
      SELECT contract_id AS id FROM crossclause.contract_favourite
      WHERE organisation_id = $1 AND project_id = $2 AND account_id = $3
    `, [scope.organisationId, scope.projectId, scope.actorId])
    return rows.map(row => row.id)
  })
}

export async function setContractFavourite(pool: Pool, scope: ContractScope, favourite: boolean) {
  if (!validUuid(scope.contractId) || typeof favourite !== "boolean") return "unavailable"
  return withOrganisationWrite(pool, scope, async client => {
    const change = favourite ? `
      INSERT INTO crossclause.contract_favourite (organisation_id, project_id, contract_id, account_id)
      SELECT organisation_id, project_id, contract_id, $4::uuid FROM visible_contract
      ON CONFLICT DO NOTHING
    ` : `
      DELETE FROM crossclause.contract_favourite AS f USING visible_contract AS c
      WHERE (f.organisation_id, f.project_id, f.contract_id) = (c.organisation_id, c.project_id, c.contract_id)
        AND f.account_id = $4
    `
    const { rows } = await client.query<{ available: boolean }>(`
      WITH visible_contract AS (
        SELECT organisation_id, project_id, contract_id FROM crossclause.contract
        WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3
      ), change AS (${change})
      SELECT EXISTS (SELECT FROM visible_contract) AS available
    `, [scope.organisationId, scope.projectId, scope.contractId, scope.actorId])
    return rows[0]?.available ? "saved" : "unavailable"
  })
}
