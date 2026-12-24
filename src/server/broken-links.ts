// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { brokenLinks } from "../lib/broken-links.ts"
import { readDraft } from "../lib/contract.ts"
import { withOrganisationRead, type OrganisationScope } from "./organisations.ts"

type LinkedContract = { projectId: string; project: string; contractId: string; title: string; draft: unknown; removed: string[] }

/** Lists links to removed clauses in the drafts this person can edit. An inaccessible destination is never reported. */
export function listBrokenLinks(pool: Pool, scope: OrganisationScope) {
  return withOrganisationRead(pool, scope, async client => {
    // The path filter only skips drafts without a suspect target, following targetClause. brokenLinks decides which links are broken.
    const { rows } = await client.query<LinkedContract>(`
      WITH removed AS MATERIALIZED (
        SELECT link.project_id, link.contract_id, array_agg(link.link_id::text) AS links
        FROM crossclause.contract_clause_link AS link
        JOIN crossclause.contract AS target ON (target.organisation_id, target.project_id, target.contract_id)
          = (link.organisation_id, link.target_project_id, link.target_contract_id)
        JOIN crossclause.contract_revision AS saved ON (saved.organisation_id, saved.project_id, saved.contract_id, saved.revision)
          = (target.organisation_id, target.project_id, target.contract_id, target.head_revision)
        WHERE link.organisation_id = $1 AND NOT coalesce(saved.draft -> 'order', saved.draft -> 'clauses') ? link.target_clause_id
        GROUP BY link.project_id, link.contract_id
      )
      SELECT contract.project_id AS "projectId", project.name AS project, contract.contract_id AS "contractId",
        contract.title, head.draft, coalesce(removed.links, '{}') AS removed
      FROM crossclause.contract
      JOIN crossclause.project USING (organisation_id, project_id)
      JOIN crossclause.contract_revision AS head ON (head.organisation_id, head.project_id, head.contract_id, head.revision)
        = (contract.organisation_id, contract.project_id, contract.contract_id, contract.head_revision)
      LEFT JOIN removed ON (removed.project_id, removed.contract_id) = (contract.project_id, contract.contract_id)
      WHERE contract.organisation_id = $1 AND crossclause.can_edit_project(contract.organisation_id, contract.project_id)
        AND (removed.links IS NOT NULL OR EXISTS (
          SELECT FROM jsonb_path_query(head.draft -> 'clauses', '$.**?(@.type == "reference").attrs.target') AS target
          WHERE NOT coalesce(head.draft -> 'order', head.draft -> 'clauses') ? CASE target #>> '{}'
            WHEN 'business-day' THEN 'definitions' ELSE regexp_replace(target #>> '{}', '^business-day:', '') END
        ))
      ORDER BY project.name, contract.title, contract.contract_id
    `, [scope.organisationId])
    return rows.flatMap(({ draft, removed, ...contract }) => {
      const links = brokenLinks(readDraft(JSON.stringify(draft)), new Set(removed))
      return links.length ? [{ ...contract, links }] : []
    })
  })
}
