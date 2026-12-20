// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import type { ContractScope } from "./contracts.ts"
import { withOrganisationRead, withOrganisationWrite } from "./organisations.ts"
import { projectEventCursor } from "./project-access-events.ts"
import type { ProjectScope } from "./projects.ts"

type ExportFormat = "word" | "pdf" | "integrity-report" | "rationale-report"

export function recordDocumentExport(pool: Pool, scope: ContractScope, snapshot: { id: string; revision: number },
  requestId: string, format: ExportFormat) {
  return withOrganisationWrite(pool, scope, async client => {
    const result = await client.query(`
      INSERT INTO crossclause.document_export_event (organisation_id, project_id, contract_id, snapshot_id, revision, request_id, format)
      SELECT snapshot.organisation_id, snapshot.project_id, snapshot.contract_id, snapshot.snapshot_id, snapshot.revision, $6::uuid, $7
      FROM crossclause.contract_snapshot AS snapshot
      WHERE snapshot.organisation_id = $1 AND snapshot.project_id = $2 AND snapshot.contract_id = $3
        AND snapshot.snapshot_id = $4 AND snapshot.revision = $5
        AND crossclause.has_project_editor_grant(snapshot.organisation_id, snapshot.project_id)
    `, [scope.organisationId, scope.projectId, scope.contractId, snapshot.id, snapshot.revision, requestId, format])
    return result.rowCount === 1
  })
}

export function recordDraftPdfPreparation(pool: Pool, scope: ContractScope, revision: number, requestId: string) {
  return withOrganisationWrite(pool, scope, async client => {
    const result = await client.query(`
      INSERT INTO crossclause.document_export_event (organisation_id, project_id, contract_id, revision, request_id, format)
      SELECT saved.organisation_id, saved.project_id, saved.contract_id, saved.revision, $5::uuid, 'pdf'
      FROM crossclause.contract_revision AS saved
      WHERE (saved.organisation_id, saved.project_id, saved.contract_id, saved.revision) = ($1, $2, $3, $4)
        AND crossclause.has_project_editor_grant(saved.organisation_id, saved.project_id)
    `, [scope.organisationId, scope.projectId, scope.contractId, revision, requestId])
    return result.rowCount === 1
  })
}

type DocumentExportEvent = {
  id: string
  actorId: string
  actor: string
  contractId: string
  snapshotId: string | null
  revision: number
  requestId: string
  at: Date
  format: ExportFormat
}

const pageSize = 25

export function listDocumentExportEvents(pool: Pool, scope: ProjectScope, before: string | null) {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<DocumentExportEvent>(`
      SELECT event_id::text AS id, actor_id AS "actorId", actor_name AS actor, contract_id AS "contractId",
        snapshot_id AS "snapshotId", revision, request_id AS "requestId", created_at AS at, format
      FROM crossclause.document_export_event
      WHERE organisation_id = $1 AND project_id = $2 AND ($3::bigint IS NULL OR event_id < $3::bigint)
      ORDER BY event_id DESC LIMIT $4
    `, [scope.organisationId, scope.projectId, projectEventCursor(before), pageSize + 1])
    return {
      events: rows.slice(0, pageSize),
      earlier: rows.length > pageSize ? rows[pageSize - 1].id : null,
    }
  })
}
