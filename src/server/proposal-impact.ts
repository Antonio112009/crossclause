// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { isClauseId, readDraft, type ClauseId } from "../lib/contract.ts"
import { contractLink } from "../lib/contract-links.ts"
import { nodeKey, projectLinkMap, type ContractLinkRow, type NodeKey, type SemanticLinkRow } from "../lib/project-link-map.ts"
import type { ProposalImpactResult, ProposalLocation, ProposalRoot } from "../lib/proposal-impact.ts"
import { validUuid, withOrganisationRead, type OrganisationScope } from "./organisations.ts"

const maxDocuments = 100
const maxLocations = 300
const uuid = (value: unknown) => typeof value === "string" && validUuid(value)
const address = (item: Pick<ProposalRoot, "projectId" | "contractId">) =>
  item.projectId.toLowerCase() + "/" + item.contractId.toLowerCase()

type Saved = {
  projectId: string; contractId: string; title: string; revision: number; draft: string
  editable: boolean; links: ContractLinkRow[]; semantic: SemanticLinkRow[]
}

/** Look upstream from the edited clauses. The project map resolves the actual
 * inline references, defined terms and marked dependencies in each draft. */
function impact(organisationId: string, roots: Map<NodeKey, ProposalRoot>, rows: Saved[]): ProposalImpactResult {
  const saved = new Map(rows.slice(0, maxDocuments).map(row => [address(row), row]))
  if ([...roots.values()].some(root => !saved.get(address(root))?.editable)) return { status: "unavailable" }
  if ([...roots.values()].some(root => saved.get(address(root))?.revision !== root.revision)) return { status: "stale" }
  const sources = [...saved].map(([id, row]) => ({
    id, title: row.title, draft: readDraft(row.draft),
    href: `/workspace/${organisationId}/projects/${row.projectId}/contracts/${row.contractId}`,
  }))
  const map = projectLinkMap(sources, [...saved.values()].flatMap(row => row.links),
    [...saved.values()].flatMap(row => row.semantic))
  const nodes = new Map(map.contracts.flatMap(contract => contract.nodes.map(node => [node.key, { node, contract }] as const)))
  const incoming = Map.groupBy(map.links, link => link.to)
  const positions = new Map([...roots.keys()].map((key, i) => [key, i]))
  const locations: ProposalLocation[] = []
  let limited = rows.length > maxDocuments
  // Visit each location once, keeping all edges between displayed clauses,
  // including cycles, shared dependencies and links between edited clauses.
  for (const key of positions.keys()) {
    const entry = nodes.get(key)
    if (!entry) return { status: "stale" }
    const { node, contract } = entry
    const { projectId, contractId, revision } = saved.get(contract.id)!
    const clause = key.slice(contract.id.length + 1) as ClauseId
    locations.push({
      projectId, contractId, revision, clause, contract: contract.title, title: node.title, number: node.number,
      href: contractLink(contract.href, { clause, revision }),
      text: node.text.length > 1500 ? node.text.slice(0, 1500).toWellFormed() + "…" : node.text,
    })
    for (const { from } of incoming.get(key) ?? []) {
      if (positions.has(from)) continue
      if (positions.size >= maxLocations) limited = true
      else positions.set(from, positions.size)
    }
  }
  const links = map.links.flatMap(link => {
    const from = positions.get(link.from)
    const to = positions.get(link.to)
    return from === undefined || to === undefined ? [] : [{ from, to, types: link.types,
      ...(link.semantic && { semantic: { id: link.semantic.id, changed: link.semantic.changed } }) }]
  })
  return { status: "ready", locations, links, limited }
}

export async function readProposalImpact(pool: Pool, scope: OrganisationScope, roots: ProposalRoot[]): Promise<ProposalImpactResult> {
  if (!uuid(scope.actorId) || !uuid(scope.organisationId) || !Array.isArray(roots) ||
      !roots.length || roots.length > maxDocuments) return { status: "invalid" }
  const selected = new Map<NodeKey, ProposalRoot>()
  for (const root of roots) {
    if (!uuid(root?.projectId) || !uuid(root.contractId) || !isClauseId(root.clause) ||
        !Number.isInteger(root.revision) || root.revision < 1 || root.revision > 2_147_483_647) return { status: "invalid" }
    const key = nodeKey(address(root), root.clause)
    if (selected.has(key)) return { status: "invalid" }
    selected.set(key, root)
  }
  // One statement pins heads, link generations and both ends' read grants to
  // the same snapshot. Do not traverse old registrations after a reference is
  // removed, or follow a target recreated with a previously used identifier.
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<Saved>(`
      WITH RECURSIVE saved AS NOT MATERIALIZED (
        SELECT c.project_id, c.contract_id, c.title, c.created_at, r.revision, r.draft
        FROM crossclause.contract c
        JOIN crossclause.contract_revision r USING (organisation_id, project_id, contract_id)
        JOIN crossclause.project p USING (organisation_id, project_id)
        WHERE c.organisation_id = $1 AND r.revision = c.head_revision AND p.archived_at IS NULL
      ), active AS NOT MATERIALIZED (
        SELECT l.* FROM crossclause.contract_clause_link l
        JOIN saved s USING (project_id, contract_id)
        JOIN saved t ON (t.project_id, t.contract_id) = (l.target_project_id, l.target_contract_id)
        WHERE l.organisation_id = $1 AND t.created_at <= l.confirmed_at
          AND t.draft -> 'clauses' ? l.target_clause_id
          AND EXISTS (
            SELECT FROM jsonb_path_query(s.draft, '$.clauses.*.** ? (@.type == "textVariable").attrs.id') field(id)
            WHERE lower(field.id #>> '{}') = l.link_id::text
          )
      ), confirmed AS (
        -- The view already checks both current revisions. Only project
        -- archive status remains to be checked for this live preview.
        SELECT l.* FROM crossclause.current_semantic_link l
        JOIN crossclause.project s USING (organisation_id, project_id)
        JOIN crossclause.project t ON (t.organisation_id, t.project_id) = (l.organisation_id, l.target_project_id)
        WHERE l.organisation_id = $1 AND s.archived_at IS NULL AND t.archived_at IS NULL
      ), dependencies AS (
        SELECT project_id, contract_id, target_project_id, target_contract_id FROM active
        UNION ALL
        SELECT project_id, contract_id, target_project_id, target_contract_id FROM confirmed
      ), requested AS (
        SELECT DISTINCT project_id, contract_id FROM unnest($2::uuid[], $3::uuid[]) input(project_id, contract_id)
      ), upstream AS (
        SELECT project_id, contract_id FROM requested
        UNION
        SELECT a.project_id, a.contract_id FROM upstream u
        JOIN dependencies a ON (a.target_project_id, a.target_contract_id) = (u.project_id, u.contract_id)
      ), candidates AS MATERIALIZED (
        SELECT * FROM upstream LIMIT $4
      )
      SELECT s.project_id AS "projectId", s.contract_id AS "contractId", s.title, s.revision, s.draft::text,
        crossclause.can_edit_project($1, s.project_id) AS editable,
        coalesce((SELECT json_agg(json_build_object(
          'id', a.link_id, 'source', a.project_id || '/' || a.contract_id,
          'target', a.target_project_id || '/' || a.target_contract_id,
          'clause', a.target_clause_id, 'relationship', a.relationship) ORDER BY a.link_id)
          FROM active a JOIN candidates t ON (t.project_id, t.contract_id) = (a.target_project_id, a.target_contract_id)
          WHERE (a.project_id, a.contract_id) = (s.project_id, s.contract_id)), '[]') AS links,
        coalesce((SELECT json_agg(json_build_object(
          'id', l.id, 'source', l.project_id || '/' || l.contract_id, 'from', l.clause_id,
          'target', l.target_project_id || '/' || l.target_contract_id, 'clause', l.target_clause_id,
          'changed', l.changed) ORDER BY l.id)
          FROM confirmed l JOIN candidates t ON (t.project_id, t.contract_id) = (l.target_project_id, l.target_contract_id)
          WHERE (l.project_id, l.contract_id) = (s.project_id, s.contract_id)), '[]') AS semantic
      FROM candidates JOIN saved s USING (project_id, contract_id)
      LEFT JOIN requested r USING (project_id, contract_id)
      ORDER BY r.contract_id IS NULL, s.title, s.project_id, s.contract_id
    `, [scope.organisationId, roots.map(item => item.projectId), roots.map(item => item.contractId), maxDocuments + 1])
    return impact(scope.organisationId, selected, rows)
  })
}
