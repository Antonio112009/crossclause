// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool, PoolClient } from "pg"
import type { ContractScope } from "./contracts.ts"
import { validUuid, withOrganisationRead, withOrganisationWrite } from "./organisations.ts"

type ScheduleScope = ContractScope & { snapshotId: string }
type ScheduleTarget = { contractId: string; snapshotId: string }
export type LinkedScheduleSnapshot = ScheduleTarget & { title: string; name: string; revision: number }
export const copiedScheduleSnapshotName = "Copy with schedules"

export function scheduleTarget(value: unknown): ScheduleTarget | null {
  if (typeof value !== "string") return null
  const [contractId, snapshotId, extra] = value.toLowerCase().split(":")
  return validUuid(contractId) && validUuid(snapshotId) && extra === undefined ? { contractId, snapshotId } : null
}
type Schedule = LinkedScheduleSnapshot & { headRevision: number }
type ScheduleEdge = { linkId: string; agreement: Schedule; schedule: Schedule }
export type ScheduleDependency = { item: Schedule; via: Schedule[] }

function snapshotKey({ contractId, snapshotId }: Pick<Schedule, "contractId" | "snapshotId">) {
  return `${contractId}:${snapshotId}`
}

function indirectDependencies(start: string, links: Map<string, ScheduleEdge[]>, target: (edge: ScheduleEdge) => Schedule) {
  const seen = new Set([start])
  const pending = [{ key: start, via: [] as Schedule[] }]
  const found: ScheduleDependency[] = []
  for (const { key, via } of pending) {
    for (const edge of links.get(key) ?? []) {
      const item = target(edge)
      const next = snapshotKey(item)
      if (seen.has(next)) continue
      seen.add(next)
      if (via.length) found.push({ item, via })
      pending.push({ key: next, via: [...via, item] })
    }
  }
  return found
}

export function listSchedulesOmittedFromCopy(pool: Pool, scope: ContractScope, snapshotIds: string[]) {
  return listLinkedScheduleSnapshots(pool, scope, snapshotIds, { requireEdit: true })
}

export function listLinkedScheduleSnapshots(pool: Pool, scope: ContractScope, snapshotIds: string[], { requireEdit }: { requireEdit: boolean }):
  Promise<ReadonlyMap<string, (LinkedScheduleSnapshot & { linkId: string })[]>> {
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<LinkedScheduleSnapshot & { linkId: string; sourceId: string }>(`
      SELECT link.agreement_snapshot_id AS "sourceId", link.link_id AS "linkId", target.contract_id AS "contractId",
        target.snapshot_id AS "snapshotId", contract.title, target.name, target.revision
      FROM crossclause.snapshot_schedule_link AS link
      JOIN crossclause.contract_snapshot AS target ON
        (target.organisation_id, target.project_id, target.contract_id, target.snapshot_id) =
        (link.organisation_id, link.project_id, link.schedule_contract_id, link.schedule_snapshot_id)
      JOIN crossclause.contract ON
        (contract.organisation_id, contract.project_id, contract.contract_id) =
        (target.organisation_id, target.project_id, target.contract_id)
      WHERE (link.organisation_id, link.project_id, link.agreement_contract_id) = ($1, $2, $3)
        AND link.agreement_snapshot_id = ANY ($4::uuid[]) AND link.removed_at IS NULL
        AND (NOT $5::boolean OR crossclause.can_edit_project(link.organisation_id, link.project_id))
      ORDER BY contract.title, target.revision DESC, target.name, target.snapshot_id
    `, [scope.organisationId, scope.projectId, scope.contractId, snapshotIds, requireEdit])
    return Map.groupBy(rows, item => item.sourceId)
  })
}

export function listCopyScheduleCandidates(pool: Pool, scope: ScheduleScope, destination: string) {
  if (![scope.projectId, scope.contractId, scope.snapshotId, destination].every(validUuid)) return Promise.resolve(null)
  return withOrganisationRead(pool, scope, async client => {
    const { rows } = await client.query<{ candidates: LinkedScheduleSnapshot[] }>(`
      SELECT coalesce((
        SELECT jsonb_agg(jsonb_build_object('contractId', target.contract_id, 'snapshotId', target.snapshot_id,
          'title', contract.title, 'name', target.name, 'revision', target.revision)
          ORDER BY contract.title, target.revision DESC, target.name, target.snapshot_id)
        FROM crossclause.contract_snapshot AS target JOIN crossclause.contract USING (organisation_id, project_id, contract_id)
        WHERE (target.organisation_id, target.project_id) = ($1, $5)
      ), '[]'::jsonb) AS candidates
      FROM crossclause.contract_snapshot AS source
      WHERE (source.organisation_id, source.project_id, source.contract_id, source.snapshot_id) = ($1, $2, $3, $4)
        AND crossclause.can_edit_project($1, $2) AND crossclause.can_edit_project($1, $5)
    `, [scope.organisationId, scope.projectId, scope.contractId, scope.snapshotId, destination])
    return rows[0]?.candidates ?? null
  })
}

export async function storeCopiedSchedules(client: PoolClient, scope: ScheduleScope, schedules: (ScheduleTarget & { linkId: string })[]) {
  const keys = [scope.organisationId, scope.projectId, scope.contractId, scope.snapshotId, scope.actorId]
  const snapshot = await client.query(`
    INSERT INTO crossclause.contract_snapshot (organisation_id, project_id, contract_id, snapshot_id, revision, named_by, name)
    SELECT $1::uuid, $2::uuid, $3::uuid, $4::uuid, 1, $5::uuid, $6
    WHERE crossclause.can_edit_project($1, $2)
    ON CONFLICT DO NOTHING
  `, [...keys, copiedScheduleSnapshotName])
  if (!snapshot.rowCount) {
    const previous = await client.query(`
      SELECT FROM crossclause.contract_snapshot
      WHERE (organisation_id, project_id, contract_id, snapshot_id, named_by) = ($1, $2, $3, $4, $5)
        AND revision = 1 AND name = $6 AND crossclause.can_edit_project($1, $2)
    `, [...keys, copiedScheduleSnapshotName])
    if (!previous.rowCount) throw Error("The initial schedule snapshot is unavailable")
    return
  }
  const added = await client.query(`
    INSERT INTO crossclause.snapshot_schedule_link (organisation_id, project_id, agreement_contract_id,
      agreement_snapshot_id, link_id, schedule_contract_id, schedule_snapshot_id, linked_by)
    SELECT target.organisation_id, target.project_id, $3::uuid, $4::uuid,
      choice."linkId", target.contract_id, target.snapshot_id, $5::uuid
    FROM jsonb_to_recordset($6::jsonb) AS choice("contractId" uuid, "snapshotId" uuid, "linkId" uuid)
    JOIN crossclause.contract_snapshot AS target ON (target.contract_id, target.snapshot_id) = (choice."contractId", choice."snapshotId")
    WHERE (target.organisation_id, target.project_id) = ($1, $2) AND crossclause.can_edit_project($1, $2)
  `, [...keys, JSON.stringify(schedules)])
  if (added.rowCount !== schedules.length) throw Error("A selected schedule snapshot is unavailable")
}

export function readSnapshotScheduleRegister(pool: Pool, scope: ScheduleScope) {
  const keys = [scope.organisationId, scope.projectId, scope.contractId, scope.snapshotId]
  return withOrganisationRead(pool, scope, async client => {
    const source = await client.query<{ title: string; name: string; revision: number; canEdit: boolean }>(`
      SELECT agreement.title, snapshot.name, snapshot.revision,
        crossclause.can_edit_project(snapshot.organisation_id, snapshot.project_id) AS "canEdit"
      FROM crossclause.contract_snapshot AS snapshot
      JOIN crossclause.contract AS agreement USING (organisation_id, project_id, contract_id)
      WHERE (snapshot.organisation_id, snapshot.project_id, snapshot.contract_id, snapshot.snapshot_id) = ($1, $2, $3, $4)
    `, keys)
    const agreement = source.rows[0]
    if (!agreement) return null
    const edges = await client.query<ScheduleEdge>(`
      SELECT link.link_id AS "linkId",
        jsonb_build_object('contractId', source.contract_id, 'snapshotId', source.snapshot_id, 'title', agreement.title,
          'name', source.name, 'revision', source.revision, 'headRevision', agreement.head_revision) AS agreement,
        jsonb_build_object('contractId', target.contract_id, 'snapshotId', target.snapshot_id, 'title', schedule.title,
          'name', target.name, 'revision', target.revision, 'headRevision', schedule.head_revision) AS schedule
      FROM crossclause.snapshot_schedule_link AS link
      JOIN crossclause.contract_snapshot AS source ON
        (source.organisation_id, source.project_id, source.contract_id, source.snapshot_id) =
        (link.organisation_id, link.project_id, link.agreement_contract_id, link.agreement_snapshot_id)
      JOIN crossclause.contract AS agreement ON (agreement.organisation_id, agreement.project_id, agreement.contract_id) =
        (source.organisation_id, source.project_id, source.contract_id)
      JOIN crossclause.contract_snapshot AS target ON
        (target.organisation_id, target.project_id, target.contract_id, target.snapshot_id) =
        (link.organisation_id, link.project_id, link.schedule_contract_id, link.schedule_snapshot_id)
      JOIN crossclause.contract AS schedule ON (schedule.organisation_id, schedule.project_id, schedule.contract_id) =
        (target.organisation_id, target.project_id, target.contract_id)
      WHERE (link.organisation_id, link.project_id) = ($1, $2) AND link.removed_at IS NULL
      ORDER BY agreement.title, source.revision DESC, source.name, source.snapshot_id,
        schedule.title, target.revision DESC, target.name, target.snapshot_id
    `, [scope.organisationId, scope.projectId])
    const byAgreement = Map.groupBy(edges.rows, edge => snapshotKey(edge.agreement))
    const bySchedule = Map.groupBy(edges.rows, edge => snapshotKey(edge.schedule))
    const start = snapshotKey(scope)
    const links = (byAgreement.get(start) ?? []).map(({ schedule, linkId }) => ({ ...schedule, linkId }))
    const usedBy = (bySchedule.get(start) ?? []).map(({ agreement }) => agreement)
    const linked = new Set(links.map(snapshotKey))
    const available = agreement.canEdit ? await client.query<Schedule & { linkId: null }>(`
      SELECT target.contract_id AS "contractId", target.snapshot_id AS "snapshotId", contract.title,
        target.name, target.revision, contract.head_revision AS "headRevision", NULL AS "linkId"
      FROM crossclause.contract_snapshot AS target JOIN crossclause.contract USING (organisation_id, project_id, contract_id)
      WHERE target.organisation_id = $1 AND target.project_id = $2 AND target.contract_id <> $3
        AND crossclause.can_edit_project(target.organisation_id, target.project_id)
      ORDER BY contract.title, target.revision DESC, target.name, target.snapshot_id
    `, [scope.organisationId, scope.projectId, scope.contractId]) : undefined
    return {
      agreement, links, candidates: available?.rows.filter(item => !linked.has(snapshotKey(item))) ?? [], usedBy,
      indirectSchedules: indirectDependencies(start, byAgreement, edge => edge.schedule),
      indirectAgreements: indirectDependencies(start, bySchedule, edge => edge.agreement),
    }
  })
}

export async function linkSnapshotSchedule(pool: Pool, scope: ScheduleScope, requestId: string, target: string) {
  const selection = scheduleTarget(target)
  if (!selection || !validUuid(requestId) || selection.contractId === scope.contractId.toLowerCase()) return false
  const { contractId, snapshotId } = selection
  const keys = [scope.organisationId, scope.projectId, scope.contractId, scope.snapshotId, requestId, contractId, snapshotId]
  return withOrganisationWrite(pool, scope, async client => {
    const result = await client.query(`
      INSERT INTO crossclause.snapshot_schedule_link (organisation_id, project_id, agreement_contract_id,
        agreement_snapshot_id, link_id, schedule_contract_id, schedule_snapshot_id, linked_by)
      SELECT source.organisation_id, source.project_id, source.contract_id, source.snapshot_id,
        $5::uuid, target.contract_id, target.snapshot_id, $8::uuid
      FROM crossclause.contract_snapshot AS source JOIN crossclause.contract_snapshot AS target USING (organisation_id, project_id)
      WHERE (source.organisation_id, source.project_id, source.contract_id, source.snapshot_id) = ($1, $2, $3, $4)
        AND (target.contract_id, target.snapshot_id) = ($6, $7)
        AND crossclause.can_edit_project(source.organisation_id, source.project_id)
      ON CONFLICT DO NOTHING
    `, [...keys, scope.actorId])
    if (result.rowCount) return true
    const active = await client.query(`
      SELECT FROM crossclause.snapshot_schedule_link AS link
      WHERE (organisation_id, project_id, agreement_contract_id, agreement_snapshot_id, schedule_contract_id, schedule_snapshot_id)
        = ($1, $2, $3, $4, $5, $6) AND removed_at IS NULL AND crossclause.can_edit_project(organisation_id, project_id)
    `, [scope.organisationId, scope.projectId, scope.contractId, scope.snapshotId, contractId, snapshotId])
    return active.rowCount === 1
  })
}

export async function unlinkSnapshotSchedule(pool: Pool, scope: ScheduleScope, linkId: string) {
  if (!validUuid(linkId)) return false
  const keys = [scope.organisationId, scope.projectId, scope.contractId, scope.snapshotId, linkId]
  return withOrganisationWrite(pool, scope, async client => {
    const updated = await client.query(`
      UPDATE crossclause.snapshot_schedule_link SET removed_at = now(), removed_by = $6
      WHERE (organisation_id, project_id, agreement_contract_id, agreement_snapshot_id, link_id) = ($1, $2, $3, $4, $5)
        AND removed_at IS NULL AND crossclause.can_edit_project(organisation_id, project_id)
    `, [...keys, scope.actorId])
    if (updated.rowCount) return true
    const earlier = await client.query(`
      SELECT FROM crossclause.snapshot_schedule_link
      WHERE (organisation_id, project_id, agreement_contract_id, agreement_snapshot_id, link_id) = ($1, $2, $3, $4, $5)
        AND removed_at IS NOT NULL AND crossclause.can_edit_project(organisation_id, project_id)
    `, keys)
    return earlier.rowCount === 1
  })
}
