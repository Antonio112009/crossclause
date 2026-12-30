// SPDX-License-Identifier: AGPL-3.0-only
import type { PoolClient } from "pg"
import { isClauseId } from "../lib/contract.ts"
import { contractLink } from "../lib/contract-links.ts"
import type { RecheckTarget, SuggestedFact } from "../lib/memory-extraction.ts"
import type { ContractScope } from "./contracts.ts"

// Keep lexical hints conservative. The current-clause index uses the simple
// dictionary, which would otherwise match common verbs and party labels.
const generic = new Set([
  "about", "agreement", "also", "been", "both", "business", "client", "company", "contract", "customer",
  "does", "each", "from", "have", "into", "must", "only", "party", "shall", "should", "supplier", "that",
  "their", "them", "they", "this", "under", "which", "will", "with", "without", "would",
  "была", "было", "будет", "быть", "договор", "договору", "если", "есть", "клиент", "клиента", "компания",
  "компании", "может", "наша", "нашей", "теперь", "только", "этот", "этой", "чтобы",
])

function terms({ text, quote }: SuggestedFact) {
  // The editor may write in the language of the agreement and request
  // explanations in another. Search both the original and the proposed text.
  const words = (text + " " + quote).match(/\p{L}+/gu) ?? []
  const significant = words.filter(word => word.length <= 48 && (word.length >= 4 || /^\p{Lu}{3}$/u.test(word)))
  return [...new Set(significant.map(word => word.toLowerCase()).filter(word => !generic.has(word)))]
    .sort((a, b) => b.length - a.length).slice(0, 8)
}

type Candidate = Pick<RecheckTarget, "project" | "title" | "reason"> & {
  idx: number
  project_id: string
  contract_id: string
  clause: string | null
  test: string | null
  term: string | null
}

// Resolve all suggestions in one local snapshot. Only references already
// matched to the supplied profile by the extraction parser reach this point.
export async function memoryTargets(client: PoolClient, scope: ContractScope, clientId: string | null,
  suggestions: SuggestedFact[]): Promise<RecheckTarget[][]> {
  const targets = suggestions.map((): RecheckTarget[] => [])
  if (!suggestions.length) return targets
  const criteria = suggestions.map((item, idx) => ({
    idx, party: item.party, ids: item.matches.map(ref => ref.id), words: terms(item),
  }))
  const { organisationId, projectId, contractId, actorId } = scope
  const { rows } = await client.query<Candidate>(`
    WITH facts AS (
      SELECT * FROM jsonb_to_recordset($6::jsonb) AS f(idx integer, party text, ids text[], words text[])
    ), keywords AS (
      SELECT idx, word, plainto_tsquery('pg_catalog.simple', word) AS query
      FROM facts CROSS JOIN LATERAL unnest(words) AS word
    ), projects AS MATERIALIZED (
      SELECT p.project_id, p.name, EXISTS (
        SELECT FROM crossclause.project_client WHERE (organisation_id, project_id, client_id) = ($1, p.project_id, $5)
      ) AS linked
      FROM crossclause.project p
      WHERE p.organisation_id = $1 AND p.archived_at IS NULL AND crossclause.can_edit_project($1, p.project_id)
    ), agreements AS MATERIALIZED (
      SELECT c.project_id, c.contract_id, c.head_revision, c.title, p.name AS project, p.linked,
        to_tsvector('pg_catalog.simple', c.title) AS title_fts
      FROM crossclause.contract c JOIN projects p USING (project_id)
      WHERE c.organisation_id = $1 AND $4::uuid = nullif(current_setting('crossclause.actor_id', true), '')::uuid
        AND EXISTS (
          SELECT FROM crossclause.contract origin JOIN projects source USING (project_id)
          WHERE (origin.organisation_id, origin.project_id, origin.contract_id) = ($1, $2, $3)
            AND ($5::uuid IS NULL OR source.linked)
        )
    ), candidates (idx, project_id, contract_id, priority, clause, test, term, score) AS (
      -- A test may still hold an older snapshot. The fact ID, unlike its version,
      -- survives a correction. Drop the deep link if the clause has since gone.
      SELECT f.idx, t.project_id, t.contract_id, 1, s.clause_id, t.definition->>'title', NULL::text, 0
      FROM crossclause.contract_test t
      JOIN agreements a USING (project_id, contract_id)
      JOIN facts f ON EXISTS (
        SELECT FROM jsonb_array_elements(t.definition->'facts') entry
        WHERE entry->>'party' = f.party AND entry #>> '{memory,id}' = ANY(f.ids)
      )
      LEFT JOIN crossclause.contract_clause_search s
        ON (s.organisation_id, s.project_id, s.contract_id, s.revision, s.clause_id)
          = ($1, t.project_id, t.contract_id, a.head_revision, t.definition->>'clause')
      WHERE t.organisation_id = $1 AND t.actor_id = $4
      UNION ALL
      SELECT k.idx, s.project_id, s.contract_id, 2, s.clause_id, NULL,
        (array_agg(k.word ORDER BY length(k.word) DESC, k.word))[1], count(*)
      FROM keywords k JOIN crossclause.contract_clause_search s ON s.title_fts @@ k.query OR s.body_fts @@ k.query
      JOIN agreements a USING (project_id, contract_id)
      WHERE s.organisation_id = $1 AND s.revision = a.head_revision
      GROUP BY k.idx, s.project_id, s.contract_id, s.clause_id
      UNION ALL
      SELECT k.idx, a.project_id, a.contract_id, 2, NULL, NULL, k.word, 1
      FROM agreements a JOIN keywords k ON a.title_fts @@ k.query
      UNION ALL
      SELECT f.idx, a.project_id, a.contract_id, 3, NULL, NULL, NULL, 0
      FROM facts f JOIN agreements a ON a.linked AND f.party = 'client'
    ), best AS (
      SELECT DISTINCT ON (idx, project_id, contract_id) *
      FROM candidates
      ORDER BY idx, project_id, contract_id, priority, score DESC, clause, test, term
    ), ranked AS (
      SELECT b.*, a.title, a.project, row_number() OVER (PARTITION BY idx ORDER BY
        priority, score DESC, (project_id = $2) DESC, a.title, project_id, contract_id) AS position
      FROM best b JOIN agreements a USING (project_id, contract_id) JOIN facts f USING (idx)
      WHERE f.party = 'company' OR a.linked
    )
    SELECT idx, project_id, contract_id, project, title, clause, test, term,
      CASE priority WHEN 1 THEN 'linked' WHEN 2 THEN 'wording' ELSE 'client' END AS reason
    FROM ranked WHERE position <= 5 ORDER BY idx, position
  `, [organisationId, projectId, contractId, actorId, clientId, JSON.stringify(criteria)])
  for (const row of rows) {
    const path = `/workspace/${organisationId}/projects/${row.project_id}/contracts/${row.contract_id}`
    const link = contractLink(path, isClauseId(row.clause) ? { clause: row.clause } : {})
    targets[row.idx].push({
      projectId: row.project_id, contractId: row.contract_id,
      title: row.title, project: row.project, reason: row.reason,
      href: row.reason === "linked" ? link + "#checks" : link,
      ...(row.test && { test: row.test }), ...(row.term && { term: row.term }),
    })
  }
  return targets
}
