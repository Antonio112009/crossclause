// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { readDraft } from "../lib/contract.ts"
import type { ScenarioBasis } from "../lib/scenarios.ts"
import type { ContractScope } from "./contracts.ts"
import { validUuid, withOrganisationRead } from "./organisations.ts"

// A single snapshot binds the comparison to the live head and the same
// editable contract. No role, facts or findings leave the editor.
export async function readScenarioBasis(pool: Pool, scope: ContractScope, baseline: number, revision: number): Promise<ScenarioBasis> {
  if (![scope.organisationId, scope.projectId, scope.contractId, scope.actorId].every(id => typeof id === "string" && validUuid(id)) ||
    !Number.isInteger(baseline) || !Number.isInteger(revision) || baseline < 1 || baseline > revision ||
    revision > 2_147_483_647) return { status: "denied" }

  return withOrganisationRead<ScenarioBasis>(pool, scope, async client => {
    const { rows: [row] } = await client.query<{ draft: string; current: boolean }>(`
      SELECT r.draft::text AS draft, c.head_revision = $5 AS current
      FROM crossclause.contract c
      JOIN crossclause.contract_revision r USING (organisation_id, project_id, contract_id)
      WHERE (c.organisation_id, c.project_id, c.contract_id, r.revision) = ($1, $2, $3, $4)
        AND crossclause.can_edit_project(c.organisation_id, c.project_id)
    `, [scope.organisationId, scope.projectId, scope.contractId, baseline, revision])
    if (!row) return { status: "denied" }
    if (!row.current) return { status: "unavailable" }
    return { status: "ready", draft: readDraft(row.draft) }
  })
}
