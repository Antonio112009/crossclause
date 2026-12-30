// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { documentConversationsEnabled } from "./chat-enabled.ts"
import { readDraft } from "../lib/contract.ts"
import { projectLinkMap, type ContractLinkRow, type ProjectMap } from "../lib/project-link-map.ts"
import { withOrganisationRead } from "./organisations.ts"
import type { ProjectScope } from "./projects.ts"

/** Row security applies to both ends of a link, so one that leads to an inaccessible contract yields no row here. */
export function readProjectLinkMap(pool: Pool, scope: ProjectScope): Promise<ProjectMap> {
  const { organisationId, projectId } = scope
  return withOrganisationRead(pool, scope, async client => {
    const { rows: links } = await client.query<ContractLinkRow>(`
      SELECT link.link_id AS id, link.project_id || '/' || link.contract_id AS source,
        link.target_project_id || '/' || link.target_contract_id AS target,
        link.target_clause_id AS clause, link.relationship
      FROM crossclause.contract_clause_link AS link
      JOIN crossclause.contract AS source USING (organisation_id, project_id, contract_id)
      JOIN crossclause.contract AS target ON (target.organisation_id, target.project_id, target.contract_id)
        = (link.organisation_id, link.target_project_id, link.target_contract_id)
      WHERE link.organisation_id = $1 AND $2::uuid IN (link.project_id, link.target_project_id)
      ORDER BY link.link_id
    `, [organisationId, projectId])
    const { rows } = await client.query<{ id: string; contractId: string; projectId: string; title: string; project: string; draft: unknown; canEdit: boolean }>(`
      SELECT contract.project_id || '/' || contract.contract_id AS id, contract.contract_id AS "contractId",
        contract.project_id AS "projectId", contract.title, project.name AS project, saved.draft,
        crossclause.can_edit_project(contract.organisation_id, contract.project_id) AS "canEdit"
      FROM crossclause.contract
      JOIN crossclause.project USING (organisation_id, project_id)
      JOIN crossclause.contract_revision AS saved ON (saved.organisation_id, saved.project_id, saved.contract_id, saved.revision)
        = (contract.organisation_id, contract.project_id, contract.contract_id, contract.head_revision)
      WHERE contract.organisation_id = $1 AND (contract.project_id = $2 OR contract.project_id || '/' || contract.contract_id = ANY($3::text[]))
      ORDER BY contract.project_id <> $2, project.name, project.project_id, contract.title, contract.contract_id
    `, [organisationId, projectId, [...new Set(links.flatMap(link => [link.source, link.target]))]])
    const map = projectLinkMap(rows.map(row => ({
      id: row.id, title: row.title, draft: readDraft(JSON.stringify(row.draft)),
      href: `/workspace/${organisationId}/projects/${row.projectId}/contracts/${row.contractId}`,
      ...(row.projectId !== projectId.toLowerCase() && { project: row.project }),
    })), links)
    if (documentConversationsEnabled()) {
      const editable = new Set(rows.filter(row => row.canEdit).map(row => row.id))
      for (const contract of map.contracts) if (editable.has(contract.id)) contract.canDiscuss = true
    }
    return map
  })
}
