// SPDX-License-Identifier: AGPL-3.0-only
import { createHash } from "node:crypto"
import type { Pool, PoolClient } from "pg"
import { documentConversationsEnabled } from "./chat-enabled.ts"
import { readDraft } from "../lib/contract.ts"
import { projectLinkMap, type ContractLinkRow, type ProjectMap, type SemanticLinkRow } from "../lib/project-link-map.ts"
import { withOrganisationRead } from "./organisations.ts"
import type { ProjectScope } from "./projects.ts"

/** Row security applies to both ends of a link, so one that leads to an inaccessible contract yields no row here. */
export function readProjectLinkMap(pool: Pool, scope: ProjectScope): Promise<ProjectMap> {
  return withOrganisationRead(pool, scope, async client => (await projectMapSnapshot(client, scope)).map)
}

// Generation pins are for server comparisons only. Never return them in the browser map.
export async function projectMapSnapshot(client: PoolClient, scope: ProjectScope) {
  const { organisationId, projectId, actorId } = scope
  const { rows: links } = await client.query<ContractLinkRow>(`
    SELECT link.link_id AS id, link.project_id || '/' || link.contract_id AS source,
      link.target_project_id || '/' || link.target_contract_id AS target,
      link.target_clause_id AS clause, link.relationship
    FROM crossclause.contract_clause_link AS link
    JOIN crossclause.contract AS source USING (organisation_id, project_id, contract_id)
    JOIN crossclause.contract AS target ON (target.organisation_id, target.project_id, target.contract_id)
      = (link.organisation_id, link.target_project_id, link.target_contract_id)
    WHERE link.organisation_id = $1 AND $2::uuid IN (link.project_id, link.target_project_id)
      AND target.created_at <= link.confirmed_at
    ORDER BY link.link_id
  `, [organisationId, projectId])
  // Use a single snapshot for the two current texts, their confirmed
  // versions and the map nodes. A revision elsewhere never marks this pair.
  const { rows } = await client.query<{ id: string; contractId: string; projectId: string; title: string; project: string
    draft: unknown; canEdit: boolean; semantic: SemanticLinkRow[]; revision: number; requestId: string; created: string }>(`
    WITH confirmed AS (
      SELECT l.id, l.project_id || '/' || l.contract_id AS source,
        l.target_project_id || '/' || l.target_contract_id AS target,
        l.clause_id AS "from", l.target_clause_id AS clause, l.changed,
        (crossclause.can_edit_project($1, l.project_id) AND crossclause.can_edit_project($1, l.target_project_id)) AS "canRemove"
      FROM crossclause.current_semantic_link l
      WHERE l.organisation_id = $1 AND $2::uuid IN (l.project_id, l.target_project_id)
    )
    SELECT contract.project_id || '/' || contract.contract_id AS id, contract.contract_id AS "contractId",
      contract.project_id AS "projectId", contract.title, project.name AS project, saved.draft,
      saved.revision, saved.request_id AS "requestId", extract(epoch FROM contract.created_at)::text AS created,
      coalesce((SELECT json_agg(c ORDER BY c.id) FROM confirmed c
        WHERE c.source = contract.project_id || '/' || contract.contract_id), '[]') AS semantic,
      crossclause.can_edit_project(contract.organisation_id, contract.project_id) AS "canEdit"
    FROM crossclause.contract
    JOIN crossclause.project USING (organisation_id, project_id)
    JOIN crossclause.contract_revision AS saved ON (saved.organisation_id, saved.project_id, saved.contract_id, saved.revision)
      = (contract.organisation_id, contract.project_id, contract.contract_id, contract.head_revision)
    WHERE contract.organisation_id = $1 AND (contract.project_id = $2 OR contract.project_id || '/' || contract.contract_id = ANY($3::text[])
      OR EXISTS (SELECT FROM confirmed c WHERE (contract.project_id || '/' || contract.contract_id) IN (c.source, c.target)))
    ORDER BY contract.project_id <> $2, project.name, project.project_id, contract.title, contract.contract_id
  `, [organisationId, projectId, [...new Set(links.flatMap(link => [link.source, link.target]))]])
  const map = projectLinkMap(rows.map(row => ({
    id: row.id, title: row.title, draft: readDraft(JSON.stringify(row.draft)),
    href: `/workspace/${organisationId}/projects/${row.projectId}/contracts/${row.contractId}`,
    ...(row.projectId !== projectId.toLowerCase() && { project: row.project }),
  })), links, rows.flatMap(row => row.semantic))
  const revisions = new Map(rows.map(({ id, revision, requestId, created, canEdit }) =>
    [id, { revision, requestId, created, canEdit }]))
  const chat = documentConversationsEnabled()
  for (const contract of map.contracts) {
    const saved = revisions.get(contract.id)!
    contract.revision = saved.revision
    if (!saved.canEdit) continue
    map.editor = { organisationId, actorId }
    contract.canTrial = true
    if (chat) contract.canDiscuss = true
  }
  if (map.editor) {
    map.projectId = projectId.toLowerCase()
    // Pin only visible contracts. An inaccessible or disconnected external
    // record must never change the stamp, even when the raw query saw it.
    const visible = map.contracts.map(contract => {
      const { revision, requestId, created } = revisions.get(contract.id)!
      return [contract.id, revision, requestId, created]
    })
    const edges = map.links.map(link => [link.from, link.to, link.types, link.references, link.semantic?.id])
    map.trialStamp = createHash("sha256").update(JSON.stringify([visible, edges])).digest("hex")
  }
  return { map, revisions }
}
