// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool, PoolClient } from "pg"
import { readDraft } from "../lib/contract.ts"
import { contractLink } from "../lib/contract-links.ts"
import type { DraftingScheduleEvidence, DraftingScheduleSource, InspectionScheduleSource } from "../lib/drafting-questions.ts"
import { draftTextVariables } from "../lib/text-variables.ts"
import type { ContractScope } from "./contracts.ts"
import { withOrganisationRead } from "./organisations.ts"

// A revision may have several named snapshots pointing to the same
// schedule. Keep the originating names and read each linked version once.
export async function readLinkedScheduleRows(client: PoolClient, scope: ContractScope, agreementRevision: number,
  { snapshotId, includeDraft, target }: {
    snapshotId?: string; includeDraft: boolean; target?: { contractId: string; snapshotId: string }
  }) {
  const { rows } = await client.query<{
    contractId: string; snapshotId: string; title: string; snapshot: string; revision: number; draft: unknown
    head: number; agreements: string[]
  }>(`
    WITH linked_schedules AS (
      SELECT link.schedule_contract_id, link.schedule_snapshot_id, array_agg(agreement.name ORDER BY agreement.name) AS agreements
      FROM crossclause.snapshot_schedule_link AS link
      JOIN crossclause.contract_snapshot AS agreement
        ON (agreement.organisation_id, agreement.project_id, agreement.contract_id, agreement.snapshot_id)
          = (link.organisation_id, link.project_id, link.agreement_contract_id, link.agreement_snapshot_id)
      WHERE (link.organisation_id, link.project_id, link.agreement_contract_id) = ($1, $2, $3)
        AND crossclause.can_edit_project(link.organisation_id, link.project_id)
        AND agreement.revision = $4 AND ($5::uuid IS NULL OR agreement.snapshot_id = $5)
        AND link.removed_at IS NULL
        AND ($7::uuid IS NULL OR (link.schedule_contract_id, link.schedule_snapshot_id) = ($7, $8::uuid))
      GROUP BY link.schedule_contract_id, link.schedule_snapshot_id
    )
    SELECT schedule.contract_id AS "contractId", schedule.snapshot_id AS "snapshotId",
      contract.title, schedule.name AS snapshot, schedule.revision, contract.head_revision AS head, link.agreements,
      CASE WHEN $6::boolean THEN saved.draft END AS draft
    FROM linked_schedules AS link
    JOIN crossclause.contract_snapshot AS schedule
      ON (schedule.organisation_id, schedule.project_id, schedule.contract_id, schedule.snapshot_id)
        = ($1, $2, link.schedule_contract_id, link.schedule_snapshot_id)
    JOIN crossclause.contract AS contract USING (organisation_id, project_id, contract_id)
    JOIN crossclause.contract_revision AS saved USING (organisation_id, project_id, contract_id, revision)
    ORDER BY contract.title, schedule.name, schedule.revision, schedule.snapshot_id
  `, [scope.organisationId, scope.projectId, scope.contractId, agreementRevision, snapshotId ?? null,
    includeDraft, target?.contractId ?? null, target?.snapshotId ?? null])
  return rows
}

export function listDraftingScheduleEvidence(pool: Pool, scope: ContractScope, agreementRevision: number,
  { snapshotId, includeInspection = false }: { snapshotId?: string; includeInspection?: boolean } = {},
): Promise<DraftingScheduleEvidence> {
  return withOrganisationRead(pool, scope, async client => {
    const rows = await readLinkedScheduleRows(client, scope, agreementRevision, { snapshotId, includeDraft: includeInspection })

    const schedules: DraftingScheduleSource[] = []
    const inspectionSources: InspectionScheduleSource[] = []
    for (const schedule of rows) {
      const scheduleHref = `/workspace/${scope.organisationId}/projects/${scope.projectId}/contracts/${schedule.contractId}`
      const saved = {
        id: `${schedule.contractId}:${schedule.snapshotId}`, title: schedule.title, snapshot: schedule.snapshot, revision: schedule.revision,
        href: contractLink(scheduleHref, { revision: schedule.revision }),
      }
      schedules.push(saved)
      if (!includeInspection) continue
      const draft = readDraft(JSON.stringify(schedule.draft))
      const seen = new Set<string>()
      for (const clause of draft.order) {
        const fields = draftTextVariables({ order: [clause], clauses: draft.clauses })
        for (const field of fields.values()) {
          if (field.name.toLowerCase() !== "inspection period" || seen.has(field.id)) continue
          seen.add(field.id)
          inspectionSources.push({
            ...saved, id: `${saved.id}:${field.id}`, value: field.value,
            href: contractLink(scheduleHref, { revision: schedule.revision, clause }),
          })
        }
      }
    }
    return { agreementRevision, schedules, inspectionSources }
  })
}
