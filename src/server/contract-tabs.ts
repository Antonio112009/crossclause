// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import type { ContractTab, readContractTab } from "../lib/contract-tabs.ts"
import { withOrganisationRead, type OrganisationScope } from "./organisations.ts"

type Target = NonNullable<ReturnType<typeof readContractTab>>

export function readVisibleContractTabs(pool: Pool, scope: OrganisationScope, targets: readonly Target[]) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<{ ordinal: number; title: string }>(`
      SELECT requested.position::integer AS ordinal, contract.title
      FROM unnest($2::uuid[], $3::uuid[], $4::integer[]) WITH ORDINALITY AS requested(project_id, contract_id, revision, position)
      JOIN crossclause.contract AS contract ON contract.organisation_id = $1
        AND (contract.project_id, contract.contract_id) = (requested.project_id, requested.contract_id)
      JOIN crossclause.contract_revision AS revision ON
        (revision.organisation_id, revision.project_id, revision.contract_id) = (contract.organisation_id, contract.project_id, contract.contract_id)
        AND revision.revision = COALESCE(requested.revision, contract.head_revision)
      ORDER BY requested.position
    `, [scope.organisationId, targets.map(tab => tab.projectId), targets.map(tab => tab.contractId), targets.map(tab => tab.revision)])
    return rows.map(({ ordinal, title }): ContractTab => {
      const { href, revision } = targets[ordinal - 1]
      return { href, title, revision }
    })
  })
}
