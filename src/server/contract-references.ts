// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool, PoolClient } from "pg"
import { clauseOutline } from "../lib/clause-hierarchy.ts"
import { contractLink } from "../lib/contract-links.ts"
import { destinationChanges, storedReferences, type ContractReferences, type OutgoingReference, type ReferenceContract,
  type ReferenceDestination } from "../lib/contract-references.ts"
import { excerpt, isClauseId, readDraft, targetTitle, type ClauseId, type OrderedDraft, type ReferenceRelationship } from "../lib/contract.ts"
import { draftTextVariables, readTextVariableValue } from "../lib/text-variables.ts"
import type { ContractScope } from "./contracts.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite } from "./organisations.ts"

type RevisionKey = { projectId: string; contractId: string; revision: number }
type Named = { contract: string; project: string }

const revisionKey = ({ projectId, contractId, revision }: RevisionKey) => `${projectId}:${contractId}:${revision}`
const validRevision = (value: number) => Number.isInteger(value) && value > 0 && value <= 2_147_483_647

async function readDrafts(client: PoolClient, organisationId: string, wanted: RevisionKey[]) {
  const unique = [...new Map(wanted.map(item => [revisionKey(item), item])).values()]
  if (!unique.length) return new Map<string, OrderedDraft>()
  const { rows } = await client.query<RevisionKey & { draft: unknown }>(`
    SELECT saved.project_id AS "projectId", saved.contract_id AS "contractId", saved.revision, saved.draft
    FROM unnest($2::uuid[], $3::uuid[], $4::integer[]) AS wanted (project_id, contract_id, revision)
    JOIN crossclause.contract_revision AS saved USING (project_id, contract_id, revision)
    WHERE saved.organisation_id = $1
  `, [organisationId, unique.map(item => item.projectId), unique.map(item => item.contractId), unique.map(item => item.revision)])
  return new Map(rows.map(row => [revisionKey(row), readDraft(JSON.stringify(row.draft))]))
}

/** Row security decides which contracts are visible, so an inaccessible one contributes neither a row nor a count. */
export function listContractReferences(pool: Pool, scope: ContractScope): Promise<ContractReferences | null> {
  const { organisationId, projectId, contractId, actorId } = scope
  const keys = [organisationId, projectId, contractId]
  const href = (item: { projectId: string; contractId: string }, clause?: ClauseId) =>
    contractLink(`/workspace/${organisationId}/projects/${item.projectId}/contracts/${item.contractId}`, { clause })

  return withOrganisationRead(pool, scope, async client => {
    const own = await client.query<{ reviews: boolean }>(`
      SELECT EXISTS (
        SELECT FROM crossclause.membership
        WHERE organisation_id = $1 AND account_id = $4 AND revoked_at IS NULL AND permission_role <> 'reader'
      ) AS reviews
      FROM crossclause.contract WHERE (organisation_id, project_id, contract_id) = ($1, $2, $3)
    `, [...keys, actorId])
    if (!own.rows[0]) return null
    const { reviews } = own.rows[0]

    const leaving = (await client.query<{
      id: string; relationship: ReferenceRelationship; clause: ClauseId; confirmed: number; confirmedWording: string
      projectId: string; contractId: string; head: number | null
    } & { [Name in keyof Named]: string | null }>(`
      SELECT link.link_id AS id, link.relationship, link.target_clause_id AS clause, link.confirmed_revision AS confirmed,
        link.confirmed_wording AS "confirmedWording",
        link.target_project_id AS "projectId", link.target_contract_id AS "contractId",
        target.head_revision AS head, target.title AS contract, project.name AS project
      FROM crossclause.contract_clause_link AS link
      LEFT JOIN (crossclause.contract AS target JOIN crossclause.project USING (organisation_id, project_id))
        ON (target.organisation_id, target.project_id, target.contract_id)
          = (link.organisation_id, link.target_project_id, link.target_contract_id)
      WHERE (link.organisation_id, link.project_id, link.contract_id) = ($1, $2, $3)
      ORDER BY link.link_id
    `, keys)).rows

    const arriving = (await client.query<Named & {
      id: string; relationship: ReferenceRelationship; clause: ClauseId; projectId: string; contractId: string; head: number
    }>(`
      SELECT link.link_id AS id, link.relationship, link.target_clause_id AS clause,
        source.project_id AS "projectId", source.contract_id AS "contractId",
        source.head_revision AS head, source.title AS contract, project.name AS project
      FROM crossclause.contract_clause_link AS link
      JOIN crossclause.contract AS source USING (organisation_id, project_id, contract_id)
      JOIN crossclause.project USING (organisation_id, project_id)
      WHERE (link.organisation_id, link.target_project_id, link.target_contract_id) = ($1, $2, $3)
      ORDER BY source.title, source.contract_id, link.link_id
    `, keys)).rows

    const drafts = await readDrafts(client, organisationId, [
      ...leaving.flatMap(link => link.head === null ? [] : [{ ...link, revision: link.head }, { ...link, revision: link.confirmed }]),
      ...arriving.map(link => ({ ...link, revision: link.head })),
    ])

    const outgoing = leaving.map((link): OutgoingReference => {
      const { id, clause, head, contract, project, relationship } = link
      const current = head === null ? undefined : drafts.get(revisionKey({ ...link, revision: head }))
      const confirmed = drafts.get(revisionKey({ ...link, revision: link.confirmed }))
      if (head === null || contract === null || project === null || !current || !confirmed) return { id, available: false }
      const present = Boolean(current.clauses[clause])
      const shown = present ? current : confirmed
      const outline = clauseOutline(shown)
      return {
        id, available: true, relationship, contract, project, revision: head,
        href: href(link, present ? clause : undefined),
        confirmedWording: reviews ? link.confirmedWording : null,
        confirmedNumber: !reviews ? null : clauseOutline(confirmed).get(clause)?.number.toString() ?? null,
        number: present ? outline.get(clause)?.number.toString() ?? null : null,
        title: targetTitle(clause, shown.clauses),
        excerpt: excerpt(shown.clauses[clause], outline).slice(0, 280),
        changes: reviews ? destinationChanges(confirmed, current, clause) : [],
      }
    })

    // A stored link counts only while the referring draft still uses it.
    const incoming = arriving.flatMap(link => {
      const { id, clause, contract, project, relationship } = link
      const draft = drafts.get(revisionKey({ ...link, revision: link.head }))
      if (!draft) return []
      const outline = clauseOutline(draft)
      const known = new Set([id])
      return draft.order.flatMap(source => {
        const wording = storedReferences(draft.clauses[source], known).get(id)
        return wording === undefined ? [] : [{
          id, clause, relationship, contract, project, source, wording, href: href(link, source),
          number: String(outline.get(source)?.number ?? ""), title: targetTitle(source, draft.clauses),
          excerpt: excerpt(draft.clauses[source], outline).slice(0, 280),
        }]
      })
    })
    return { outgoing, incoming }
  })
}

export function listReferenceContracts(pool: Pool, scope: ContractScope): Promise<ReferenceContract[] | null> {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<{ contracts: ReferenceContract[] }>(`
      SELECT coalesce((
        SELECT jsonb_agg(jsonb_build_object('projectId', target.project_id, 'contractId', target.contract_id,
          'title', target.title, 'project', project.name) ORDER BY project.name, project.project_id, target.title, target.contract_id)
        FROM crossclause.contract AS target JOIN crossclause.project USING (organisation_id, project_id)
        WHERE target.organisation_id = $1 AND target.contract_id <> $3
      ), '[]'::jsonb) AS contracts
      FROM crossclause.contract AS source
      WHERE (source.organisation_id, source.project_id, source.contract_id) = ($1, $2, $3)
        AND crossclause.can_edit_project($1, $2)
    `, [scope.organisationId, scope.projectId, scope.contractId])
    return rows[0]?.contracts ?? null
  })
}

async function readDestination(client: PoolClient, scope: ContractScope, target: { projectId: string; contractId: string }, revision?: number) {
  const { rows } = await client.query<{ revision: number; draft: unknown }>(`
    SELECT saved.revision, saved.draft
    FROM crossclause.contract AS target JOIN crossclause.contract_revision AS saved USING (organisation_id, project_id, contract_id)
    WHERE (target.organisation_id, target.project_id, target.contract_id) = ($1, $2, $3)
      AND saved.revision = coalesce($4::integer, target.head_revision) AND crossclause.can_edit_project($1, $5)
  `, [scope.organisationId, target.projectId, target.contractId, revision ?? null, scope.projectId])
  const row = rows[0]
  return row ? { revision: row.revision, draft: readDraft(JSON.stringify(row.draft)) } : null
}

export async function readReferenceDestination(pool: Pool, scope: ContractScope,
  target: { projectId: string; contractId: string }): Promise<ReferenceDestination | null> {
  if (![target.projectId, target.contractId].every(validUuid)) return null
  return withOrganisationRead(pool, scope, async client => {
    const found = await readDestination(client, scope, target)
    return found && { revision: found.revision, clauses: [...clauseOutline(found.draft).values()].map(({ id, number }) =>
      ({ id, number: String(number), title: targetTitle(id, found.draft.clauses) })) }
  })
}

export async function linkContractClause(pool: Pool, scope: ContractScope, input: {
  id: string; projectId: string; contractId: string; revision: number; clause: string; relationship: ReferenceRelationship
  wording: string
}) {
  const { id, clause, revision, relationship } = input
  const wording = readTextVariableValue(input.wording)
  if (![id, input.projectId, input.contractId].every(validUuid) || !isClauseId(clause) || !validRevision(revision) || !wording ||
    input.contractId.toLowerCase() === scope.contractId.toLowerCase()) return false
  return withOrganisationWrite(pool, scope, async client => {
    const destination = await readDestination(client, scope, input, revision)
    if (!destination?.draft.clauses[clause]) return false
    const keys = [scope.organisationId, scope.projectId, scope.contractId, id, input.projectId, input.contractId, clause,
      relationship, revision, scope.actorId, wording]
    const added = await client.query(`
      INSERT INTO crossclause.contract_clause_link (organisation_id, project_id, contract_id, link_id,
        target_project_id, target_contract_id, target_clause_id, relationship, confirmed_revision, confirmed_by, confirmed_wording)
      SELECT $1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6::uuid, $7, $8, $9::integer, $10::uuid, $11
      FROM crossclause.contract WHERE (organisation_id, project_id, contract_id) = ($1, $2, $3)
      ON CONFLICT DO NOTHING
    `, keys)
    if (added.rowCount) return true
    const previous = await client.query(`
      SELECT FROM crossclause.contract_clause_link
      WHERE (organisation_id, project_id, contract_id, link_id, target_project_id, target_contract_id, target_clause_id,
        relationship, confirmed_revision, confirmed_by, confirmed_wording) = ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
    `, keys)
    return previous.rowCount === 1
  })
}

/** Clears a review mark once the saved draft carries the wording that the editor confirmed. */
export async function confirmContractReference(pool: Pool, scope: ContractScope, input: { id: string; revision: number; wording: string }) {
  if (!validUuid(input.id) || !validRevision(input.revision)) return false
  return withOrganisationWrite(pool, scope, async client => {
    const { rows } = await client.query<{ draft: unknown }>(`
      SELECT saved.draft
      FROM crossclause.contract AS source JOIN crossclause.contract_revision AS saved USING (organisation_id, project_id, contract_id)
      WHERE (source.organisation_id, source.project_id, source.contract_id) = ($1, $2, $3)
        AND saved.revision = source.head_revision AND crossclause.can_edit_project($1, $2)
      FOR SHARE OF source
    `, [scope.organisationId, scope.projectId, scope.contractId])
    if (!rows[0]) return false
    const wording = draftTextVariables(readDraft(JSON.stringify(rows[0].draft))).get(input.id.toLowerCase())?.value
    if (wording !== input.wording) return false
    const confirmed = await client.query(`
      UPDATE crossclause.contract_clause_link AS link
      SET confirmed_revision = $5, confirmed_by = $6, confirmed_wording = $7, confirmed_at = now()
      WHERE (link.organisation_id, link.project_id, link.contract_id, link.link_id) = ($1, $2, $3, $4)
        AND link.confirmed_revision <= $5::integer AND EXISTS (
          SELECT FROM crossclause.contract_revision AS target
          WHERE (target.organisation_id, target.project_id, target.contract_id, target.revision)
            = (link.organisation_id, link.target_project_id, link.target_contract_id, $5::integer)
            AND target.draft->'clauses' ? link.target_clause_id
        )
    `, [scope.organisationId, scope.projectId, scope.contractId, input.id, input.revision, scope.actorId, wording])
    return confirmed.rowCount === 1
  })
}
