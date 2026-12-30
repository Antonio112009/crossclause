// SPDX-License-Identifier: AGPL-3.0-only
import type { PoolClient } from "pg"
import { isClauseId, readDraft } from "../lib/contract.ts"
import type { DealBase, DealContext, DealRecord, DealRequest, DealTerm, DealVersion } from "../lib/deal-consistency.ts"
import { reviewWording } from "./contract-review.ts"
import type { ContractScope } from "./contracts.ts"
import { negotiationsEnabled } from "./negotiation.ts"
import { validRevision } from "./negotiation-assessment.ts"
import { validUuid } from "./organisations.ts"

const keys = ({ organisationId, projectId, contractId, actorId }: ContractScope) =>
  [organisationId, projectId, contractId, actorId]

// A project grant alone cannot turn a missing or inaccessible target into a
// way to browse other agreements. Contract IDs can recur in another project.
const access = `
  c.organisation_id = $1 AND c.project_id = $2
  AND $4::uuid = nullif(current_setting('crossclause.actor_id', true), '')::uuid
  AND crossclause.can_edit_project($1, $2)
  AND EXISTS (SELECT FROM crossclause.contract t
    WHERE (t.organisation_id, t.project_id, t.contract_id) = ($1, $2, $3))
`

async function savedVersion(client: PoolClient, scope: ContractScope, id: string, revision: number | null): Promise<DealVersion | null> {
  const { rows: [row] } = await client.query<DealRecord & { revision: number; saved: Date; draft: string }>(`
    SELECT c.contract_id AS id, c.title, c.head_revision AS head, r.revision, r.created_at AS saved, r.draft::text
    FROM crossclause.contract c
    JOIN crossclause.contract_revision r USING (organisation_id, project_id, contract_id)
    WHERE ${access} AND c.contract_id = $5 AND r.revision = coalesce($6::integer, c.head_revision)
      AND r.revision <= c.head_revision
      AND ($6 IS NULL OR c.contract_id <> $3 OR r.revision < c.head_revision)
  `, [...keys(scope), id, revision])
  if (!row) return null
  const draft = readDraft(row.draft)
  const clauses = reviewWording(draft).map(({ clause, heading, text }, i) => ({ id: draft.order[i], clause, heading, text }))
  return { id: row.id, title: row.title, head: row.head, revision: row.revision, savedAt: row.saved.toISOString(), clauses }
}

export async function readDealVersion(client: PoolClient, scope: ContractScope, id: string, revision: number) {
  if (typeof id !== "string" || !validUuid(id) || !validRevision(revision)) return null
  return savedVersion(client, scope, id, revision)
}

export async function canResolveDeal(client: PoolClient, scope: ContractScope) {
  const result = await client.query(`
    SELECT FROM crossclause.contract c WHERE ${access} AND c.contract_id = $3
      AND crossclause.can_discuss_contract($1, $2, $3)
      AND EXISTS (SELECT FROM crossclause.project_ai_policy($1, $2) WHERE 'drafting' = ANY(purposes))
  `, keys(scope))
  return !!result.rowCount
}

// Only the exact saved result of this editor's accepted set can consume
// approval for a projected recheck, even if another revision reads the same.
export async function resolutionDraft(client: PoolClient, scope: ContractScope, revision: number, batch?: string) {
  const { rows: [row] } = await client.query<{ draft: string }>(`
    SELECT r.draft::text FROM crossclause.contract c
    JOIN crossclause.contract_revision r USING (organisation_id, project_id, contract_id)
    WHERE ${access} AND c.contract_id = $3 AND c.head_revision = $5 AND r.revision = c.head_revision
      AND ($6::uuid IS NULL OR (r.proposal_batch AND r.request_id = $6 AND r.created_by = $4))
  `, [...keys(scope), revision, batch ?? null])
  return row ? readDraft(row.draft) : null
}

// Read only explicit agreements. An intervening offer or concession must
// advance the history version without replacing the comparison baseline.
async function confirmedTerms(client: PoolClient, scope: ContractScope) {
  if (!negotiationsEnabled()) return { latest: 0, terms: [] }
  const { rows: [row] } = await client.query<{ latest: number; terms: DealTerm[] }>(`
    WITH confirmed AS (
      SELECT DISTINCT ON (point->>'clauseId') round_number AS number, point->>'clauseId' AS "clauseId",
        point->'change'->>'clause' AS clause, point->>'heading' AS heading, point->>'agreed' AS agreed
      FROM crossclause.negotiation_round
      CROSS JOIN LATERAL jsonb_array_elements(points) AS point
      WHERE (organisation_id, project_id, contract_id) = ($1, $2, $3)
        AND point->>'clauseId' IS NOT NULL AND point->'change'->>'clause' IS NOT NULL AND point->>'agreed' <> ''
      ORDER BY point->>'clauseId', round_number DESC
    )
    SELECT coalesce((SELECT max(round_number) FROM crossclause.negotiation_round
      WHERE (organisation_id, project_id, contract_id) = ($1, $2, $3)), 0) AS latest,
      coalesce((SELECT jsonb_agg(confirmed ORDER BY number DESC, clause) FROM confirmed), '[]') AS terms
    FROM crossclause.contract c WHERE ${access} AND c.contract_id = $3
  `, keys(scope))
  return row ? { latest: row.latest, terms: row.terms.filter(term => isClauseId(term.clauseId)) } : null
}

export async function readDealBase(client: PoolClient, scope: ContractScope): Promise<DealBase | null> {
  const current = await savedVersion(client, scope, scope.contractId, null)
  if (!current) return null
  const history = await confirmedTerms(client, scope)
  if (!history) return null
  const { rows } = await client.query<DealRecord>(`
    SELECT c.contract_id AS id, c.title, c.head_revision AS head FROM crossclause.contract c
    WHERE ${access}
    ORDER BY c.title, c.contract_id
  `, keys(scope))
  // A grant or the draft can change between statements at READ COMMITTED.
  if (!rows.some(item => item.id === current.id && item.head === current.head)) return null
  const records = rows.filter(item => item.id !== current.id || item.head > 1)
  return { current, records, ...history }
}

// The metered review holds the organisation revocation lock and the target
// row during admission. Lock each selected agreement until reservation, then
// recheck all heads and the round version after settlement without locks.
export async function dealCurrent(client: PoolClient, scope: ContractScope, request: DealRequest, lock: boolean) {
  const heads = new Map([[scope.contractId.toLowerCase(), request.revision]])
  let latest: number | undefined
  for (const source of request.sources) {
    if (source.kind === "record") {
      const id = source.id.toLowerCase()
      if (heads.has(id) && heads.get(id) !== source.head) return false
      heads.set(id, source.head)
    } else if (source.kind === "round") {
      if (!negotiationsEnabled() || (latest !== undefined && source.latest !== latest)) return false
      latest = source.latest
    }
  }
  const { rows } = await client.query<Pick<DealRecord, "id" | "head">>(`
    SELECT c.contract_id AS id, c.head_revision AS head FROM crossclause.contract c
    WHERE ${access} AND c.contract_id = ANY($5::uuid[])
    ${latest === undefined ? "" : `AND $6 = (SELECT max(round_number) FROM crossclause.negotiation_round
      WHERE (organisation_id, project_id, contract_id) = ($1, $2, $3))`}
    ORDER BY c.contract_id ${lock ? "FOR SHARE OF c" : ""}
  `, [...keys(scope), [...heads.keys()], ...(latest === undefined ? [] : [latest])])
  return rows.length === heads.size && rows.every(row => row.head === heads.get(row.id))
}

export async function resolveDeal(client: PoolClient, scope: ContractScope, request: DealRequest): Promise<DealContext | null> {
  const current = await savedVersion(client, scope, scope.contractId, null)
  if (!current || current.revision !== request.revision) return null
  const sources: DealContext["sources"] = []
  const versions = new Map<string, DealVersion>()
  const history = request.sources.some(input => input.kind === "round") ? await confirmedTerms(client, scope) : null
  for (const input of request.sources) {
    const { kind, standing, priority } = input
    let text: string
    if (input.kind === "record") {
      const key = input.id + ":" + input.revision
      const record = versions.get(key) ?? await readDealVersion(client, scope, input.id, input.revision)
      if (!record || record.head !== input.head) return null
      versions.set(key, record)
      const selected = record.clauses.filter(item => input.clause === null || input.clause === item.clause)
      if (!selected.some(item => item.text.trim())) return null
      text = selected.map(item => item.clause + ". " + item.heading + "\n" + item.text).join("\n\n")
    } else if (input.kind === "round") {
      if (!history || history.latest !== input.latest || input.standing !== "agreed") return null
      const term = history.terms.find(item => item.number === input.number && item.clauseId === input.clauseId)
      if (!term) return null
      text = term.agreed
    } else {
      text = input.text
    }
    sources.push({ source: sources.length + 1, kind, standing, priority, text })
  }
  if (!await dealCurrent(client, scope, request, false)) return null
  const clauses = current.clauses.map(({ clause, heading, text }) => ({ clause, heading, text }))
  return { clauses, sources }
}
