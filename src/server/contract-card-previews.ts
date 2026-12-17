// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import type { ProjectScope } from "./projects.ts"
import { withOrganisationRead } from "./organisations.ts"

export function listContractCardPreviews(pool: Pool, scope: ProjectScope, ids: string[]) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<{ id: string; excerpt: string | null }>(`
      SELECT c.contract_id AS id, left(coalesce(first_inline.node ->> 'text',
        CASE WHEN first_inline.node ->> 'type' = 'textVariable' THEN first_inline.node #>> '{attrs,value}' END), 220) AS excerpt
      FROM crossclause.contract AS c JOIN crossclause.contract_revision AS r
        ON (c.organisation_id, c.project_id, c.contract_id, c.head_revision) =
          (r.organisation_id, r.project_id, r.contract_id, r.revision)
      CROSS JOIN LATERAL (SELECT r.draft #> ARRAY[
        'clauses', r.draft #>> '{order,0}', 'content', '0', 'content', '0'
      ] AS node) AS first_inline
      WHERE c.organisation_id = $1 AND c.project_id = $2 AND c.contract_id = ANY($3::uuid[])
    `, [scope.organisationId, scope.projectId, ids])
    return new Map(rows.map(({ id, excerpt }) => [id, excerpt?.trim() || null]))
  })
}
