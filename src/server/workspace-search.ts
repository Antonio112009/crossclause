// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { clauses } from "../lib/contract.ts"
import { searchResultLimit, type WorkspaceSearchHit, type WorkspaceSearchQuery } from "../lib/workspace-search.ts"
import { validUuid, withOrganisationRead, type OrganisationScope } from "./organisations.ts"

const legacyHeadings = Object.fromEntries(clauses.map(({ id, title }) => [id, title]))

export function searchWorkspace(pool: Pool, scope: OrganisationScope, projectId: string | null, query: WorkspaceSearchQuery) {
  if (projectId !== null && !validUuid(projectId)) throw Error("Invalid project filter")
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<WorkspaceSearchHit>(`
      WITH visible_projects AS MATERIALIZED (
        SELECT project_id, name FROM crossclause.project
        WHERE organisation_id = $1 AND archived_at IS NULL AND ($2::uuid IS NULL OR project_id = $2)
      ), visible_contracts AS MATERIALIZED (
        SELECT c.project_id, project.name AS project_name, c.contract_id, c.title, c.head_revision
        FROM crossclause.contract AS c JOIN visible_projects AS project USING (project_id)
        WHERE c.organisation_id = $1
      ), client_projects AS (
        SELECT pc.client_id, project.project_id, project.name
        FROM crossclause.project_client AS pc JOIN visible_projects AS project USING (project_id)
        WHERE pc.organisation_id = $1
      ), visible_clients AS (
        SELECT DISTINCT ON (oc.client_id) oc.client_id, cp.project_id, coalesce(cp.name, 'Client directory') AS project_name, oc.name
        FROM crossclause.organisation_client AS oc LEFT JOIN client_projects AS cp USING (client_id)
        WHERE oc.organisation_id = $1 AND ($2::uuid IS NULL OR cp.project_id IS NOT NULL)
        ORDER BY oc.client_id, cp.name, cp.project_id
      ), search_query AS (
        SELECT CASE WHEN $4::boolean THEN phraseto_tsquery('pg_catalog.simple', $3)
          ELSE plainto_tsquery('pg_catalog.simple', $3) END AS value
      ), entries (kind, project_id, project_name, contract_id, contract_title, revision, clause_id, note_id, title, body, client_id, folder_id) AS (
        SELECT 'project', project_id, name, NULL::uuid, NULL::text, NULL::integer, NULL::text, NULL::uuid, name, NULL::text, NULL::uuid, NULL::uuid
        FROM visible_projects
        UNION ALL
        SELECT 'client', project_id, project_name, NULL, NULL, NULL, NULL, NULL, name, NULL, client_id, NULL
        FROM visible_clients
        UNION ALL
        SELECT 'folder', f.project_id, project.name, NULL, NULL, NULL, NULL, NULL, f.name, NULL, NULL, f.folder_id
        FROM crossclause.project_folder AS f JOIN visible_projects AS project USING (project_id)
        WHERE f.organisation_id = $1
        UNION ALL
        SELECT 'contract', project_id, project_name, contract_id, title, head_revision, NULL, NULL, title, NULL, NULL, NULL
        FROM visible_contracts
        UNION ALL
        SELECT 'clause', c.project_id, c.project_name, c.contract_id, c.title, revision.revision, clause.id, NULL,
          COALESCE(clause.document #>> '{attrs,title}', $5::jsonb ->> clause.id, 'Clause'), passage.body, NULL, NULL
        FROM visible_contracts AS c JOIN crossclause.contract_revision AS revision
          ON (revision.organisation_id, revision.project_id, revision.contract_id, revision.revision) =
            ($1, c.project_id, c.contract_id, c.head_revision)
        CROSS JOIN LATERAL jsonb_each(revision.draft -> 'clauses') AS clause(id, document)
        CROSS JOIN LATERAL (
          WITH RECURSIVE blocks(document, path) AS (
            SELECT block.document, ARRAY[block.position]
            FROM jsonb_array_elements(clause.document -> 'content') WITH ORDINALITY AS block(document, position)
            UNION ALL
            SELECT child.document, parent.path || child.position
            FROM blocks AS parent CROSS JOIN LATERAL jsonb_array_elements(
              CASE WHEN parent.document ->> 'type' IN ('orderedList', 'bulletList', 'listItem', 'table', 'tableRow', 'tableHeader', 'tableCell')
                THEN parent.document -> 'content' END
            ) WITH ORDINALITY AS child(document, position)
          )
          SELECT string_agg(block.body, ' ' ORDER BY paragraph.path) AS body
          FROM blocks AS paragraph
          CROSS JOIN LATERAL (
            SELECT string_agg(CASE inline.node ->> 'type' WHEN 'text' THEN inline.node ->> 'text'
                WHEN 'footnote' THEN ' ' || (inline.node #>> '{attrs,text}') || ' '
                WHEN 'textVariable' THEN inline.node #>> '{attrs,value}' ELSE ' ' END,
              '' ORDER BY inline.position) AS body
            FROM jsonb_array_elements(paragraph.document -> 'content') WITH ORDINALITY AS inline(node, position)
          ) AS block
          WHERE paragraph.document ->> 'type' = 'paragraph'
        ) AS passage
        UNION ALL
        SELECT 'note', c.project_id, c.project_name, c.contract_id, c.title, note.anchor_revision, note.clause_id, note.note_id,
          NULL, note.body, NULL, NULL
        FROM visible_contracts AS c JOIN crossclause.clause_note AS note
          ON (note.organisation_id, note.project_id, note.contract_id) = ($1, c.project_id, c.contract_id)
      ), ranked AS (
        SELECT entries.*, search_query.value, row_number() OVER (PARTITION BY kind
          ORDER BY greatest(ts_rank(document.title, search_query.value), ts_rank(document.body, search_query.value)) DESC,
            project_name, contract_title, entries.title, project_id, contract_id, clause_id, note_id, client_id, folder_id) AS position
        FROM entries CROSS JOIN search_query
        CROSS JOIN LATERAL (
          SELECT to_tsvector('pg_catalog.simple', entries.title) AS title, to_tsvector('pg_catalog.simple', entries.body) AS body
        ) AS document
        WHERE document.title @@ search_query.value OR document.body @@ search_query.value
      )
      SELECT kind, project_id AS "projectId", project_name AS "projectName", contract_id AS "contractId",
        contract_title AS "contractTitle", revision, clause_id AS clause, note_id AS "noteId", client_id AS "clientId", folder_id AS "folderId", coalesce(title, 'Internal note') AS title,
        ts_headline('pg_catalog.simple', body, value, 'StartSel="", StopSel="", MaxFragments=1, MinWords=6, MaxWords=18') AS snippet
      FROM ranked WHERE position <= $6 ORDER BY kind, position
    `, [scope.organisationId, projectId, query.text, query.phrase, legacyHeadings, searchResultLimit])
    return rows
  })
}
