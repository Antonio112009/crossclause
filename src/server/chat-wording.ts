// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import type { WordingRequest, WordingResult } from "../lib/chat-wording.ts"
import { parseWorkspaceSearch, searchQueryLimit, searchResultLimit } from "../lib/workspace-search.ts"
import { isActivityRequest, readChatScope } from "./chat-activity.ts"
import { documentConversationsEnabled } from "./chat-enabled.ts"
import type { ContractScope } from "./contracts.ts"
import { withOrganisationRead } from "./organisations.ts"

export function isWordingRequest(input: Record<string, unknown>): input is WordingRequest {
  const { query, ...lookup } = input
  return isActivityRequest(lookup) && typeof query === "string" && query.length <= searchQueryLimit && !!parseWorkspaceSearch(query)
}

export async function chatWording(pool: Pool, scope: ContractScope, input: WordingRequest): Promise<WordingResult | null> {
  if (!documentConversationsEnabled() || !isWordingRequest(input)) return null
  const query = parseWorkspaceSearch(input.query)
  if (!query) return null
  return withOrganisationRead(pool, scope, async client => {
    const source = await readChatScope(client, scope, input)
    if (!source) return null
    // Search the current clause index only. General workspace results can include
    // private notes and decisions, and would apply the limit to the wrong set.
    const { rows } = await client.query<WordingResult["items"][number]>(`
      WITH lookup AS (
        SELECT CASE WHEN $5::boolean THEN phraseto_tsquery('pg_catalog.simple', $4)
          ELSE plainto_tsquery('pg_catalog.simple', $4) END AS words
      )
      SELECT p.name AS project, c.title, s.project_id AS "projectId", s.contract_id AS "contractId",
        s.revision, s.clause_id AS clause, s.title AS heading,
        left(ts_headline('pg_catalog.simple', coalesce(s.body, ''), lookup.words,
          'StartSel="", StopSel="", MaxFragments=1, MinWords=6, MaxWords=18'), 360) AS snippet
      FROM crossclause.contract_clause_search AS s
      JOIN crossclause.contract AS c ON (c.organisation_id, c.project_id, c.contract_id, c.head_revision)
        = (s.organisation_id, s.project_id, s.contract_id, s.revision)
      JOIN crossclause.project AS p ON (p.organisation_id, p.project_id) = (s.organisation_id, s.project_id)
      CROSS JOIN lookup
      WHERE s.organisation_id = $1 AND (s.project_id, s.contract_id) <> ($2, $3)
        AND (NOT $6::boolean OR s.project_id = $2)
        AND crossclause.can_edit_project(s.organisation_id, s.project_id)
        AND (s.title_fts @@ lookup.words OR s.body_fts @@ lookup.words)
      ORDER BY greatest(ts_rank(s.title_fts, lookup.words), ts_rank(s.body_fts, lookup.words)) DESC,
        p.name, c.title, s.title, s.project_id, s.contract_id, s.clause_id
      LIMIT $7
    `, [scope.organisationId, scope.projectId, scope.contractId, query.text, query.phrase, input.scope === "project", searchResultLimit + 1])
    return { name: source.name, scope: input.scope, items: rows.slice(0, searchResultLimit), more: rows.length > searchResultLimit }
  }, "snapshot")
}
