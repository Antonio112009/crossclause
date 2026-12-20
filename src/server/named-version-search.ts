// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import {
  searchResultLimit, type WorkspaceSearchApproval, type WorkspaceSearchDates,
  type WorkspaceSearchHit, type WorkspaceSearchLaw, type WorkspaceSearchQuery,
} from "../lib/workspace-search.ts"
import { validUuid, withOrganisationRead, type OrganisationScope } from "./organisations.ts"

type NamedVersionSearch = {
  projectId: string | null
  projectClient?: string | null
  query: WorkspaceSearchQuery
  law: WorkspaceSearchLaw | null
  approval: WorkspaceSearchApproval | null
  partyRole: string | null
  includeArchived: boolean
  dates: WorkspaceSearchDates
  contractTag: string | null
  starter: string | null
}

type NamedVersionHit = Omit<WorkspaceSearchHit, "kind" | "noteId" | "clause" | "clientId" | "folderId"> & { snapshotId: string }

export function searchNamedVersions(pool: Pool, scope: OrganisationScope, options: NamedVersionSearch) {
  const { projectId, projectClient = null, query, law, approval, partyRole, includeArchived, dates, contractTag, starter } = options
  if (projectId !== null && !validUuid(projectId)) throw Error("Invalid project filter")
  if (projectClient !== null && !validUuid(projectClient)) throw Error("Invalid project client filter")
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<NamedVersionHit>(`
      WITH terms AS (
        SELECT CASE WHEN $4::boolean THEN phraseto_tsquery('pg_catalog.simple', $3)
          ELSE plainto_tsquery('pg_catalog.simple', $3) END AS value
      )
      SELECT snapshot.project_id AS "projectId", project.name AS "projectName", project.archived_at IS NOT NULL AS archived,
        snapshot.contract_id AS "contractId", contract.title AS "contractTitle", snapshot.revision,
        snapshot.snapshot_id AS "snapshotId", names.label AS title,
        CASE WHEN document.original @@ terms.value AND names.label <> snapshot.name THEN snapshot.name END AS snippet,
        CASE WHEN $8::text IS NOT NULL THEN coalesce(review.status, 'unsubmitted') END AS approval,
        CASE WHEN $9::text IS NOT NULL THEN revision.drafting_brief->>'ourRole' END AS "partyRole",
        CASE WHEN $11::date IS NOT NULL OR $12::date IS NOT NULL
          THEN to_char(snapshot.named_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') END AS "matchedDate"
      FROM crossclause.contract_snapshot AS snapshot
      JOIN crossclause.project AS project USING (organisation_id, project_id)
      JOIN crossclause.contract AS contract USING (organisation_id, project_id, contract_id)
      JOIN crossclause.contract_revision AS revision USING (organisation_id, project_id, contract_id, revision)
      LEFT JOIN LATERAL (
        SELECT label FROM crossclause.snapshot_display_label AS entry
        WHERE (entry.organisation_id, entry.project_id, entry.contract_id, entry.snapshot_id) =
          (snapshot.organisation_id, snapshot.project_id, snapshot.contract_id, snapshot.snapshot_id)
        ORDER BY entry.version DESC LIMIT 1
      ) AS latest ON true
      LEFT JOIN LATERAL (
        SELECT coalesce(decision.outcome, 'pending') AS status
        FROM crossclause.snapshot_review_request AS request
        LEFT JOIN crossclause.snapshot_review_return AS decision USING (organisation_id, project_id, contract_id, revision)
        WHERE $8::text IS NOT NULL AND
          (request.organisation_id, request.project_id, request.contract_id, request.revision) =
          (snapshot.organisation_id, snapshot.project_id, snapshot.contract_id, snapshot.revision)
      ) AS review ON true
      CROSS JOIN terms
      CROSS JOIN LATERAL (SELECT coalesce(latest.label, snapshot.name) AS label) AS names
      CROSS JOIN LATERAL (
        SELECT to_tsvector('pg_catalog.simple', names.label) AS label,
          to_tsvector('pg_catalog.simple', snapshot.name) AS original
      ) AS document
      WHERE snapshot.organisation_id = $1 AND ($2::uuid IS NULL OR snapshot.project_id = $2)
        AND ($10::boolean OR project.archived_at IS NULL)
        AND ($15::uuid IS NULL OR EXISTS (
          SELECT FROM crossclause.project_client AS link
          WHERE (link.organisation_id, link.project_id, link.client_id) = (snapshot.organisation_id, snapshot.project_id, $15)
        ))
        AND (document.label @@ terms.value OR document.original @@ terms.value)
        AND ($6::text IS NULL OR CASE $6::text
          WHEN 'unset' THEN revision.governing_law_code IS NULL
          WHEN 'other' THEN revision.governing_law_code = 'other' AND lower(revision.governing_law_custom_name) = lower($7::text)
          ELSE revision.governing_law_code = $6::text
        END)
        AND ($8::text IS NULL OR (
          crossclause.can_discuss_contract(snapshot.organisation_id, snapshot.project_id, snapshot.contract_id)
          AND coalesce(review.status, 'unsubmitted') = $8::text
        ))
        AND ($9::text IS NULL OR (
          crossclause.can_edit_project(snapshot.organisation_id, snapshot.project_id)
          AND lower(revision.drafting_brief->>'ourRole') = lower($9::text)
        ))
        AND ($11::date IS NULL OR snapshot.named_at >= ($11::date::timestamp AT TIME ZONE 'UTC'))
        AND ($12::date IS NULL OR snapshot.named_at < (($12::date + 1)::timestamp AT TIME ZONE 'UTC'))
        AND ($13::text IS NULL OR EXISTS (
          SELECT FROM crossclause.contract_tag AS tag
          WHERE (tag.organisation_id, tag.project_id, tag.contract_id) =
            (snapshot.organisation_id, snapshot.project_id, snapshot.contract_id)
            AND lower(tag.label) = lower($13::text)
        ))
        AND ($14::text IS NULL OR contract.starter_template_id = $14::text)
      ORDER BY greatest(ts_rank(document.label, terms.value), ts_rank(document.original, terms.value)) DESC,
        snapshot.named_at DESC, snapshot.snapshot_id
      LIMIT $5
    `, [scope.organisationId, projectId, query.text, query.phrase, searchResultLimit,
      law === "unset" ? law : law?.code ?? null, law === "unset" ? null : law?.customName ?? null,
      approval, partyRole, includeArchived, dates.start, dates.end, contractTag, starter, projectClient])
    return rows.map<WorkspaceSearchHit>(hit => ({ ...hit, kind: "snapshot", noteId: null, clause: null, clientId: null, folderId: null }))
  })
}
