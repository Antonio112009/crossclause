// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import { readDraft } from "../lib/contract.ts"
import { contractLink } from "../lib/contract-links.ts"
import type { DraftingScheduleEvidence, DraftingScheduleSource, InspectionScheduleSource } from "../lib/drafting-questions.ts"
import { draftTextVariables } from "../lib/text-variables.ts"
import type { ContractScope } from "./contracts.ts"
import { withOrganisationRead } from "./organisations.ts"

export function listDraftingScheduleEvidence(pool: Pool, scope: ContractScope, agreementRevision: number,
  { snapshotId, includeInspection = false }: { snapshotId?: string; includeInspection?: boolean } = {},
): Promise<DraftingScheduleEvidence> {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<{
      contractId: string; snapshotId: string; title: string; snapshot: string; revision: number; draft: unknown
    }>(`
      WITH linked_schedules AS (
        SELECT DISTINCT link.schedule_contract_id, link.schedule_snapshot_id
        FROM crossclause.snapshot_schedule_link AS link
        JOIN crossclause.contract_snapshot AS agreement
          ON (agreement.organisation_id, agreement.project_id, agreement.contract_id, agreement.snapshot_id)
            = (link.organisation_id, link.project_id, link.agreement_contract_id, link.agreement_snapshot_id)
        WHERE (link.organisation_id, link.project_id, link.agreement_contract_id) = ($1, $2, $3)
          AND crossclause.can_edit_project(link.organisation_id, link.project_id)
          AND agreement.revision = $4 AND ($5::uuid IS NULL OR agreement.snapshot_id = $5)
          AND link.removed_at IS NULL
      )
      SELECT schedule.contract_id AS "contractId", schedule.snapshot_id AS "snapshotId",
        contract.title, schedule.name AS snapshot, schedule.revision, CASE WHEN $6::boolean THEN saved.draft END AS draft
      FROM linked_schedules AS link
      JOIN crossclause.contract_snapshot AS schedule
        ON (schedule.organisation_id, schedule.project_id, schedule.contract_id, schedule.snapshot_id)
          = ($1, $2, link.schedule_contract_id, link.schedule_snapshot_id)
      JOIN crossclause.contract AS contract USING (organisation_id, project_id, contract_id)
      JOIN crossclause.contract_revision AS saved USING (organisation_id, project_id, contract_id, revision)
      ORDER BY contract.title, schedule.name, schedule.revision, schedule.snapshot_id
    `, [scope.organisationId, scope.projectId, scope.contractId, agreementRevision, snapshotId ?? null, includeInspection])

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
