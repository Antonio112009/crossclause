// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { contractTagLabel } from "../lib/contract-tags.ts"
import type { ContractScope } from "./contracts.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite } from "./organisations.ts"
import type { ProjectScope } from "./projects.ts"

export function listContractTags(pool: Pool, scope: ProjectScope, contractId: string | null = null) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<{ id: string; labels: string[] }>(`
      SELECT contract_id AS id, array_agg(label ORDER BY lower(label), label) AS labels
      FROM crossclause.contract_tag
      WHERE organisation_id = $1 AND project_id = $2 AND ($3::uuid IS NULL OR contract_id = $3)
      GROUP BY contract_id
    `, [scope.organisationId, scope.projectId, contractId])
    return new Map(rows.map(({ id, labels }) => [id, labels]))
  })
}

export async function setContractTag(pool: Pool, scope: ContractScope, value: string, present: boolean) {
  const label = contractTagLabel(value)
  if (!label || !validUuid(scope.contractId)) return false
  const mutation = present
    ? `INSERT INTO crossclause.contract_tag (organisation_id, project_id, contract_id, label)
       SELECT organisation_id, project_id, contract_id, $4::text FROM editable_contract
       ON CONFLICT DO NOTHING`
    : `DELETE FROM crossclause.contract_tag AS tag USING editable_contract AS contract
       WHERE (tag.organisation_id, tag.project_id, tag.contract_id)
         = (contract.organisation_id, contract.project_id, contract.contract_id)
         AND lower(tag.label) = lower($4::text)`
  return withOrganisationWrite(pool, scope, async client => {
    const { rows } = await client.query<{ allowed: boolean }>(`
      WITH editable_contract AS MATERIALIZED (
        SELECT organisation_id, project_id, contract_id FROM crossclause.contract
        WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3
          AND crossclause.can_edit_project(organisation_id, project_id)
      ), applied AS (${mutation})
      SELECT EXISTS (SELECT FROM editable_contract) AS allowed
    `, [scope.organisationId, scope.projectId, scope.contractId, label])
    return rows[0].allowed
  })
}
