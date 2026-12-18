// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { readDraft } from "../lib/contract.ts"
import { draftTextVariables } from "../lib/text-variables.ts"
import type { ContractScope } from "./contracts.ts"
import { withOrganisationRead } from "./organisations.ts"

export function readCopySubstitutions(pool: Pool, scope: ContractScope) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows: [initial] } = await client.query<{ draft: unknown; ids: string[] }>(`
      SELECT draft, copy_review_variables AS ids
      FROM crossclause.contract_revision
      WHERE organisation_id = $1 AND project_id = $2 AND contract_id = $3 AND revision = 1
        AND cardinality(copy_review_variables) > 0
        AND crossclause.has_project_editor_grant(organisation_id, project_id)
    `, [scope.organisationId, scope.projectId, scope.contractId])
    if (!initial) return []
    const fields = draftTextVariables(readDraft(JSON.stringify(initial.draft)))
    const ids = new Set(initial.ids)
    return [...fields.values()].filter(field => ids.has(field.id))
  })
}
