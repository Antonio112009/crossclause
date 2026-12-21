// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { clauseOutline } from "../lib/clause-hierarchy.ts"
import { catalogueClausesForPurpose, type CatalogueClausePurpose } from "../lib/catalogue-clause-purpose.ts"
import { excerpt, targetTitle } from "../lib/contract.ts"
import { readContract, type ContractScope } from "./contracts.ts"
import {
  searchResultLimit,
  type WorkspaceSearchApproval, type WorkspaceSearchDates, type WorkspaceSearchHit,
  type RevisionSearchHit, type WorkspaceSearchLaw, type WorkspaceSearchQuery,
} from "../lib/workspace-search.ts"
import { validUuid, withOrganisationRead, type OrganisationScope } from "./organisations.ts"

export function searchWorkspace(pool: Pool, scope: OrganisationScope, projectId: string | null,
  query: WorkspaceSearchQuery, law: WorkspaceSearchLaw | null = null, approval: WorkspaceSearchApproval | null = null,
  partyRole: string | null = null, includeArchived = false, dates?: WorkspaceSearchDates,
  contractTag: string | null = null, starter: string | null = null, purpose: CatalogueClausePurpose | null = null,
  includeLinkedDefinitions = false, projectClient: string | null = null) {
  if (projectId !== null && !validUuid(projectId)) throw Error("Invalid project filter")
  if (projectClient !== null && !validUuid(projectClient)) throw Error("Invalid project client filter")
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<Omit<WorkspaceSearchHit, "template" | "question" | "replyId" | "decision" | "rationaleId" | "starterVersion" | "catalogueHeading"> & {
      template: WorkspaceSearchHit["template"] | null; replyId: string | null; decision: WorkspaceSearchHit["decision"] | null;
      rationaleId: string | null;
      question: WorkspaceSearchHit["question"] | null; starterVersion: number | null; catalogueHeading: string | null;
    }>(`
      WITH visible_projects AS MATERIALIZED (
        SELECT project_id, name, created_at, archived_at IS NOT NULL AS archived FROM crossclause.project AS p
        WHERE organisation_id = $1 AND ($10::boolean OR archived_at IS NULL) AND ($2::uuid IS NULL OR project_id = $2)
          AND ($17::uuid IS NULL OR EXISTS (
            SELECT FROM crossclause.project_client AS link
            WHERE (link.organisation_id, link.project_id, link.client_id) = (p.organisation_id, p.project_id, $17)
          ))
      ), visible_contracts AS MATERIALIZED (
        SELECT c.project_id, project.name AS project_name, c.contract_id, c.title, c.head_revision,
          head.drafting_brief->>'ourRole' AS party_role, head.created_at AS saved_at,
          c.starter_template_id AS starter_id, c.starter_template_version AS starter_version,
          original.draft AS catalogue_draft
        FROM crossclause.contract AS c JOIN visible_projects AS project USING (project_id)
        LEFT JOIN crossclause.contract_revision AS head ON
          ($9::text IS NOT NULL OR $11::date IS NOT NULL OR $12::date IS NOT NULL) AND
          (head.organisation_id, head.project_id, head.contract_id, head.revision) =
          (c.organisation_id, c.project_id, c.contract_id, c.head_revision)
        LEFT JOIN crossclause.contract_revision AS original ON
          $15::jsonb IS NOT NULL AND c.starter_template_id IS NOT NULL AND
          (original.organisation_id, original.project_id, original.contract_id, original.revision) =
          (c.organisation_id, c.project_id, c.contract_id, 1)
        WHERE c.organisation_id = $1 AND ($14::text IS NULL OR c.starter_template_id = $14) AND ($9::text IS NULL OR (
          crossclause.can_edit_project(c.organisation_id, c.project_id)
          AND lower(head.drafting_brief->>'ourRole') = lower($9::text)
        )) AND ($6::text IS NULL OR EXISTS (
          SELECT 1 FROM crossclause.contract_revision AS revision
          WHERE (revision.organisation_id, revision.project_id, revision.contract_id, revision.revision) =
            (c.organisation_id, c.project_id, c.contract_id, c.head_revision)
          AND CASE $6::text
            WHEN 'unset' THEN revision.governing_law_code IS NULL
            WHEN 'other' THEN revision.governing_law_code = 'other' AND lower(revision.governing_law_custom_name) = lower($7::text)
            ELSE revision.governing_law_code = $6::text
          END
        )) AND ($8::text IS NULL OR (
          crossclause.can_discuss_contract(c.organisation_id, c.project_id, c.contract_id) AND coalesce((
            SELECT coalesce(decision.outcome, 'pending')
            FROM crossclause.snapshot_review_request AS request
            LEFT JOIN crossclause.snapshot_review_return AS decision USING (organisation_id, project_id, contract_id, revision)
            WHERE (request.organisation_id, request.project_id, request.contract_id, request.revision) =
              (c.organisation_id, c.project_id, c.contract_id, c.head_revision)
          ), 'unsubmitted') = $8::text
        )) AND ($13::text IS NULL OR EXISTS (
          SELECT FROM crossclause.contract_tag AS tag
          WHERE (tag.organisation_id, tag.project_id, tag.contract_id) = (c.organisation_id, c.project_id, c.contract_id)
            AND lower(tag.label) = lower($13::text)
        ))
      ), client_projects AS (
        SELECT pc.client_id, project.project_id, project.name, project.archived
        FROM crossclause.project_client AS pc JOIN visible_projects AS project USING (project_id)
        WHERE pc.organisation_id = $1
      ), visible_clients AS (
        SELECT DISTINCT ON (oc.client_id) oc.client_id, cp.project_id, coalesce(cp.name, 'Client directory') AS project_name, oc.name, oc.created_at
        FROM crossclause.organisation_client AS oc LEFT JOIN client_projects AS cp USING (client_id)
        WHERE oc.organisation_id = $1
          AND ($17::uuid IS NULL OR (oc.client_id = $17 AND cp.project_id IS NOT NULL))
          AND (cp.project_id IS NOT NULL OR ($2::uuid IS NULL AND EXISTS (
            SELECT FROM crossclause.membership AS owner
            WHERE owner.organisation_id = oc.organisation_id AND owner.permission_role = 'owner' AND owner.revoked_at IS NULL
          )))
        ORDER BY oc.client_id, cp.archived, cp.name, cp.project_id
      ), search_query AS (
        SELECT CASE WHEN $4::boolean THEN phraseto_tsquery('pg_catalog.simple', $3)
          ELSE plainto_tsquery('pg_catalog.simple', $3) END AS value
      ), entries (kind, project_id, project_name, contract_id, contract_title, revision, clause_id, note_id, title, body, client_id, folder_id, title_fts, body_fts, occurred_at, details) AS (
        SELECT 'project', project_id, name, NULL::uuid, NULL::text, NULL::integer, NULL::text, NULL::uuid, name, NULL::text, NULL::uuid, NULL::uuid,
          NULL::tsvector, NULL::tsvector, created_at, NULL::jsonb FROM visible_projects WHERE $6::text IS NULL AND $8::text IS NULL AND $9::text IS NULL AND $13::text IS NULL AND $14::text IS NULL
        UNION ALL
        SELECT 'client', project_id, project_name, NULL, NULL, NULL, NULL, NULL, name, NULL, client_id, NULL, NULL, NULL, created_at, NULL FROM visible_clients WHERE $6::text IS NULL AND $8::text IS NULL AND $9::text IS NULL AND $13::text IS NULL AND $14::text IS NULL
        UNION ALL
        SELECT 'folder', f.project_id, project.name, NULL, NULL, NULL, NULL, NULL, f.name, NULL, NULL, f.folder_id, NULL, NULL, f.created_at, NULL
        FROM crossclause.project_folder AS f JOIN visible_projects AS project USING (project_id)
        WHERE f.organisation_id = $1 AND $6::text IS NULL AND $8::text IS NULL AND $9::text IS NULL AND $13::text IS NULL AND $14::text IS NULL
        UNION ALL
        SELECT 'template', template.project_id, project.name, NULL, NULL, NULL, NULL, NULL,
          template.name, template.purpose, NULL, NULL, NULL, NULL, template.published_at,
          jsonb_build_object('id', template.template_id, 'version', template.version)
        FROM crossclause.project_template AS template JOIN visible_projects AS project USING (project_id)
        LEFT JOIN crossclause.project_template_availability AS availability
          ON (availability.organisation_id, availability.project_id, availability.template_id, availability.template_version) =
            (template.organisation_id, template.project_id, template.template_id, template.version)
        WHERE template.organisation_id = $1 AND NOT project.archived AND availability.withdrawn IS NOT TRUE
          AND $6::text IS NULL AND $8::text IS NULL AND $9::text IS NULL AND $13::text IS NULL AND $14::text IS NULL
        UNION ALL
        SELECT 'contract', project_id, project_name, contract_id, title, head_revision, NULL, NULL, title, NULL, NULL, NULL, NULL, NULL,
          saved_at, CASE WHEN $14::text IS NOT NULL THEN jsonb_build_object('starterVersion', starter_version) END FROM visible_contracts
        UNION ALL
        SELECT coalesce(definition.kind, 'clause'), c.project_id, c.project_name, c.contract_id, c.title,
          passage.revision, passage.clause_id, NULL,
          passage.title, passage.body, NULL, NULL, passage.title_fts, passage.body_fts, c.saved_at,
          CASE WHEN $15::jsonb IS NOT NULL THEN jsonb_build_object('starterVersion', c.starter_version, 'catalogueHeading', catalogue.heading)
            WHEN $14::text IS NOT NULL THEN jsonb_build_object('starterVersion', c.starter_version) END
        FROM crossclause.contract_clause_search AS passage JOIN visible_contracts AS c
          ON (passage.project_id, passage.contract_id, passage.revision) =
            (c.project_id, c.contract_id, c.head_revision)
        CROSS JOIN search_query
        LEFT JOIN LATERAL (
          SELECT 'definition' AS kind
          FROM crossclause.contract_revision AS saved
          WHERE $16::boolean AND (saved.organisation_id, saved.project_id, saved.contract_id, saved.revision) =
            (passage.organisation_id, passage.project_id, passage.contract_id, passage.revision)
            AND jsonb_path_exists(saved.draft -> 'clauses',
              '$.*.** ? (@.type == "reference" && @.attrs.relationship == "definition" && @.attrs.target == $target)',
              jsonb_build_object('target', passage.clause_id))
        ) AS definition ON true
        LEFT JOIN jsonb_to_recordset($15::jsonb) AS catalogue(starter text, version integer, heading text)
          ON (catalogue.starter, catalogue.version, catalogue.heading) =
            (c.starter_id, c.starter_version, c.catalogue_draft -> 'clauses' -> passage.clause_id -> 'attrs' ->> 'title')
        WHERE passage.organisation_id = $1 AND (passage.title_fts @@ search_query.value OR passage.body_fts @@ search_query.value)
          AND ($15::jsonb IS NULL OR catalogue.heading IS NOT NULL)
        UNION ALL
        SELECT CASE WHEN note.reason = 'note' THEN 'note' ELSE 'question' END,
          c.project_id, c.project_name, c.contract_id, c.title, note.anchor_revision, note.clause_id, note.note_id,
          NULL, note.body, NULL, NULL,
          CASE WHEN note.reason <> 'note' THEN to_tsvector('pg_catalog.simple', note.selection_quote) END,
          NULL, note.created_at, CASE WHEN note.reason <> 'note' THEN
            jsonb_build_object('reason', note.reason, 'quote', note.selection_quote) END
        FROM visible_contracts AS c JOIN crossclause.clause_note AS note
          ON (note.organisation_id, note.project_id, note.contract_id) = ($1, c.project_id, c.contract_id)
        WHERE $6::text IS NULL AND $8::text IS NULL AND $9::text IS NULL AND $13::text IS NULL AND $14::text IS NULL
        UNION ALL
        SELECT 'reply', c.project_id, c.project_name, c.contract_id, c.title, note.anchor_revision, note.clause_id, note.note_id,
          NULL, reply.body, NULL, NULL, NULL, NULL, reply.created_at, jsonb_build_object('id', reply.activity_id)
        FROM visible_contracts AS c JOIN crossclause.clause_note AS note
          ON (note.organisation_id, note.project_id, note.contract_id) = ($1, c.project_id, c.contract_id)
        JOIN crossclause.clause_note_activity AS reply
          ON (reply.organisation_id, reply.project_id, reply.contract_id, reply.note_id) =
            (note.organisation_id, note.project_id, note.contract_id, note.note_id)
        WHERE reply.kind = 'reply' AND $6::text IS NULL AND $8::text IS NULL AND $9::text IS NULL AND $13::text IS NULL AND $14::text IS NULL
        UNION ALL
        SELECT 'decision', c.project_id, c.project_name, c.contract_id, c.title, decision.revision, decision.clause_id, NULL,
          NULL, decision.body, NULL, NULL, NULL, NULL, decision.recorded_at,
          jsonb_build_object('id', decision.decision_id, 'question', decision.question_key)
        FROM visible_contracts AS c
        JOIN LATERAL (
          SELECT DISTINCT ON (question_key) decision_id, question_key, revision, clause_id, body, recorded_at
          FROM crossclause.drafting_question_decision
          WHERE (organisation_id, project_id, contract_id) = ($1, c.project_id, c.contract_id)
          ORDER BY question_key, position DESC
        ) AS decision ON TRUE
        WHERE $6::text IS NULL AND $8::text IS NULL AND $9::text IS NULL AND $13::text IS NULL AND $14::text IS NULL
          AND $15::jsonb IS NULL AND crossclause.has_project_editor_grant($1, c.project_id)
        UNION ALL
        SELECT 'rationale', c.project_id, c.project_name, c.contract_id, c.title, entry.revision, entry.clause_id, NULL,
          saved.draft->'clauses'->entry.clause_id->'attrs'->>'title', entry.reason, NULL, NULL, ''::tsvector,
          to_tsvector('pg_catalog.simple', entry.reason), entry.recorded_at, jsonb_build_object('id', entry.entry_id)
        FROM visible_contracts AS c
        JOIN crossclause.clause_rationale AS entry
          ON (entry.organisation_id, entry.project_id, entry.contract_id) = ($1, c.project_id, c.contract_id)
        JOIN crossclause.contract_revision AS saved
          ON (saved.organisation_id, saved.project_id, saved.contract_id, saved.revision)
            = (entry.organisation_id, entry.project_id, entry.contract_id, entry.revision)
        CROSS JOIN search_query
        WHERE $6::text IS NULL AND $8::text IS NULL AND $9::text IS NULL AND $13::text IS NULL AND $14::text IS NULL
          AND $15::jsonb IS NULL AND entry.outcome <> 'superseded'
          AND to_tsvector('pg_catalog.simple', entry.reason) @@ search_query.value
          AND NOT EXISTS (
            SELECT FROM crossclause.clause_rationale AS replacement
            WHERE (replacement.organisation_id, replacement.project_id, replacement.contract_id, replacement.replaces_id)
              = (entry.organisation_id, entry.project_id, entry.contract_id, entry.entry_id)
              AND (replacement.clause_id, replacement.revision) = (entry.clause_id, entry.revision)
          )
      ), ranked AS (
        SELECT entries.*, search_query.value, row_number() OVER (PARTITION BY kind
          ORDER BY greatest(ts_rank(document.title, search_query.value), ts_rank(document.body, search_query.value)) DESC,
            project_name, contract_title, entries.title, project_id, contract_id, clause_id, note_id, client_id, folder_id,
            entries.details->>'id', (entries.details->>'version')::integer DESC) AS position
        FROM entries CROSS JOIN search_query
        CROSS JOIN LATERAL (
          SELECT coalesce(entries.title_fts, to_tsvector('pg_catalog.simple', entries.title)) AS title,
            coalesce(entries.body_fts, to_tsvector('pg_catalog.simple', entries.body)) AS body
        ) AS document
        WHERE (document.title @@ search_query.value OR document.body @@ search_query.value)
          AND ($15::jsonb IS NULL OR kind = 'clause')
          AND ($11::date IS NULL OR entries.occurred_at >= ($11::date::timestamp AT TIME ZONE 'UTC'))
          AND ($12::date IS NULL OR entries.occurred_at < (($12::date + 1)::timestamp AT TIME ZONE 'UTC'))
      )
      SELECT kind, project_id AS "projectId", project_name AS "projectName", contract_id AS "contractId",
        $10::boolean AND EXISTS (SELECT FROM visible_projects AS p WHERE p.project_id = ranked.project_id AND p.archived) AS archived,
        contract_title AS "contractTitle", revision, clause_id AS clause, note_id AS "noteId", client_id AS "clientId", folder_id AS "folderId",
        coalesce(title, CASE kind WHEN 'reply' THEN 'Discussion reply' WHEN 'decision' THEN 'Drafting decision'
          WHEN 'rationale' THEN 'Clause rationale'
          ELSE 'Internal note' END) AS title,
        ts_headline('pg_catalog.simple', CASE
          WHEN kind = 'question' AND NOT (to_tsvector('pg_catalog.simple', body) @@ value) THEN details->>'quote'
          ELSE body END, value, 'StartSel="", StopSel="", MaxFragments=1, MinWords=6, MaxWords=18') AS snippet,
        $8::text AS approval, CASE WHEN $9::text IS NOT NULL THEN (
          SELECT matched.party_role FROM visible_contracts AS matched
          WHERE (matched.project_id, matched.contract_id) = (ranked.project_id, ranked.contract_id)
        ) END AS "partyRole",
        CASE WHEN $11::date IS NOT NULL OR $12::date IS NOT NULL
          THEN to_char(ranked.occurred_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') END AS "matchedDate",
        CASE WHEN kind = 'template' THEN details END AS template,
        CASE WHEN kind = 'reply' THEN details->>'id' END AS "replyId",
        CASE WHEN kind = 'question' THEN jsonb_build_object('reason', details->>'reason', 'resolved', coalesce((
          SELECT activity.kind = 'resolve' FROM crossclause.clause_note_activity AS activity
          WHERE (activity.organisation_id, activity.project_id, activity.contract_id, activity.note_id)
            = ($1, ranked.project_id, ranked.contract_id, ranked.note_id)
            AND activity.applied AND activity.kind IN ('resolve', 'reopen')
          ORDER BY activity.position DESC LIMIT 1
        ), false)) END AS question,
        CASE WHEN kind = 'decision' THEN details END AS decision,
        CASE WHEN kind = 'rationale' THEN details->>'id' END AS "rationaleId",
        CASE WHEN kind IN ('contract', 'clause', 'definition') THEN (details->>'starterVersion')::integer END AS "starterVersion",
        CASE WHEN kind = 'clause' THEN details->>'catalogueHeading' END AS "catalogueHeading"
      FROM ranked WHERE position <= $5 ORDER BY kind, position
    `, [scope.organisationId, projectId, query.text, query.phrase, searchResultLimit,
      law === "unset" ? law : law?.code ?? null, law === "unset" ? null : law?.customName ?? null,
      approval, partyRole, includeArchived, dates?.start ?? null, dates?.end ?? null, contractTag, starter,
      purpose ? JSON.stringify(catalogueClausesForPurpose(purpose)) : null, includeLinkedDefinitions && !purpose, projectClient])
    return rows.map(({ template, replyId, decision, rationaleId, question, starterVersion, catalogueHeading, ...hit }) => ({
      ...hit, ...(template && { template }), ...(replyId && { replyId }), ...(decision && { decision }),
      ...(rationaleId && { rationaleId }), ...(starterVersion && { starterVersion }),
      ...(catalogueHeading && { catalogueHeading }), ...(question && { question }),
    }))
  })
}

export async function searchSavedRevision(pool: Pool, scope: ContractScope, revision: number, query: WorkspaceSearchQuery) {
  const saved = await readContract(pool, scope, revision)
  if (!saved) return null
  const { order, clauses } = saved.draft
  const outline = clauseOutline(saved.draft)
  const passages = order.map((clause, position) => ({
    clause, position, title: targetTitle(clause, clauses), body: excerpt(clauses[clause], outline),
  }))
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<{ hits: RevisionSearchHit[] }>(`
      SELECT coalesce((
        SELECT jsonb_agg(jsonb_build_object('clause', hit.clause, 'title', hit.title, 'snippet',
          ts_headline('pg_catalog.simple', hit.body, hit.words, 'StartSel="", StopSel="", MaxFragments=1, MinWords=6, MaxWords=18'))
          ORDER BY hit.rank DESC, hit.position)
        FROM (
          SELECT passage.*, search.words,
            greatest(ts_rank(document.title, search.words), ts_rank(document.body, search.words)) AS rank
          FROM jsonb_to_recordset($5::jsonb) AS passage(clause text, position integer, title text, body text)
          CROSS JOIN LATERAL (
            SELECT CASE WHEN $7::boolean THEN phraseto_tsquery('pg_catalog.simple', $6)
              ELSE plainto_tsquery('pg_catalog.simple', $6) END AS words
          ) AS search
          CROSS JOIN LATERAL (
            SELECT to_tsvector('pg_catalog.simple', passage.title) AS title,
              to_tsvector('pg_catalog.simple', passage.body) AS body
          ) AS document
          WHERE document.title @@ search.words OR document.body @@ search.words
          ORDER BY rank DESC, passage.position LIMIT $8
        ) AS hit
      ), '[]'::jsonb) AS hits
      FROM crossclause.contract_revision AS visible
      WHERE (visible.organisation_id, visible.project_id, visible.contract_id, visible.revision) = ($1, $2, $3, $4)
    `, [scope.organisationId, scope.projectId, scope.contractId, revision, JSON.stringify(passages),
      query.text, query.phrase, searchResultLimit])
    return rows[0]?.hits ?? null
  })
}
