// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { contractListLimit, quickSearchLimit, quickSearchTerms, type QuickSearchResults } from "../lib/quick-search.ts"
import { withOrganisationRead, type OrganisationScope } from "./organisations.ts"

/** Row security limits both lists to what the viewer can open. Without a query they hold the latest saved work.
 * Contracts of the first project, when given, come before the rest in a longer list. */
export function quickSearch(pool: Pool, scope: OrganisationScope, query: string, firstProject: string | null = null): Promise<QuickSearchResults> {
  const terms = quickSearchTerms(query)
  return withOrganisationRead(pool, scope, async client => {
    const { rows: projects } = await client.query<QuickSearchResults["projects"][number]>(`
      SELECT project.project_id AS id, project.name FROM crossclause.project
      LEFT JOIN LATERAL (
        SELECT max(head.created_at) AS saved_at FROM crossclause.contract
        JOIN crossclause.contract_revision AS head ON (head.organisation_id, head.project_id, head.contract_id, head.revision)
          = (contract.organisation_id, contract.project_id, contract.contract_id, contract.head_revision)
        WHERE (contract.organisation_id, contract.project_id) = (project.organisation_id, project.project_id)
      ) AS work ON TRUE
      WHERE project.organisation_id = $1 AND project.archived_at IS NULL
        AND NOT EXISTS (SELECT FROM unnest($2::text[]) AS term WHERE position(term IN lower(project.name)) = 0)
      ORDER BY work.saved_at DESC NULLS LAST, project.name, project.project_id LIMIT $3
    `, [scope.organisationId, terms, quickSearchLimit])
    const { rows: contracts } = await client.query<QuickSearchResults["contracts"][number]>(`
      SELECT contract.contract_id AS id, contract.project_id AS "projectId", contract.title, project.name AS project
      FROM crossclause.contract
      JOIN crossclause.project USING (organisation_id, project_id)
      JOIN crossclause.contract_revision AS head ON (head.organisation_id, head.project_id, head.contract_id, head.revision)
        = (contract.organisation_id, contract.project_id, contract.contract_id, contract.head_revision)
      WHERE contract.organisation_id = $1 AND project.archived_at IS NULL AND NOT EXISTS (
        SELECT FROM unnest($2::text[]) AS term WHERE position(term IN lower(contract.title || ' ' || project.name)) = 0
      )
      ORDER BY contract.project_id IS NOT DISTINCT FROM $4::uuid DESC, head.created_at DESC, contract.title, contract.contract_id LIMIT $3
    `, [scope.organisationId, terms, firstProject ? contractListLimit : quickSearchLimit, firstProject])
    return { projects, contracts }
  })
}
