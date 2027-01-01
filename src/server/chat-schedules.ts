// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import type { LinkedSchedule, ScheduleLookup, ScheduleResult } from "../lib/chat-schedules.ts"
import { clauseOutline } from "../lib/clause-hierarchy.ts"
import { excerpt, readDraft, targetTitle } from "../lib/contract.ts"
import { readChatScope } from "./chat-activity.ts"
import { documentConversationsEnabled } from "./chat-enabled.ts"
import type { ContractScope } from "./contracts.ts"
import { readLinkedScheduleRows } from "./drafting-schedule-sources.ts"
import { validUuid, withOrganisationRead } from "./organisations.ts"
import { scheduleTarget } from "./snapshot-schedules.ts"

export function isScheduleLookup(input: Record<string, unknown>): input is ScheduleLookup {
  const { conversation, revision, agreementRevision } = input
  const count = Object.keys(input).length
  return typeof conversation === "string" && validUuid(conversation) &&
    typeof revision === "number" && Number.isInteger(revision) && revision <= 2_147_483_647 &&
    typeof agreementRevision === "number" && Number.isInteger(agreementRevision) && agreementRevision >= 1 &&
    agreementRevision <= revision && (count === 3 || (count === 4 && !!scheduleTarget(input.target)))
}

function summary(row: Awaited<ReturnType<typeof readLinkedScheduleRows>>[number]): LinkedSchedule {
  const { contractId, snapshotId, title, snapshot, revision, head, agreements } = row
  return { target: contractId + ":" + snapshotId, title, snapshot, revision, head, agreements }
}

export async function chatSchedules(pool: Pool, scope: ContractScope, input: ScheduleLookup): Promise<ScheduleResult | null> {
  if (!documentConversationsEnabled() || !isScheduleLookup(input)) return null
  return withOrganisationRead(pool, scope, async client => {
    const { conversation, revision, agreementRevision } = input
    if (!await readChatScope(client, scope, { conversation, revision, scope: "project" })) return null
    const saved = await client.query(`
      SELECT FROM crossclause.contract_revision
      WHERE (organisation_id, project_id, contract_id, revision) = ($1, $2, $3, $4)
    `, [scope.organisationId, scope.projectId, scope.contractId, agreementRevision])
    if (!saved.rowCount) return null

    const target = scheduleTarget(input.target) ?? undefined
    const rows = await readLinkedScheduleRows(client, scope, agreementRevision, { target, includeDraft: !!target })
    if (!target) return { schedules: rows.map(summary) }
    if (rows.length !== 1) return null
    const [row] = rows
    const draft = readDraft(JSON.stringify(row.draft))
    const outline = clauseOutline(draft)
    return {
      schedule: summary(row),
      clauses: draft.order.map(id => ({
        id, number: String(outline.get(id)!.number), heading: targetTitle(id, draft.clauses),
        text: excerpt(draft.clauses[id], outline),
      })),
    }
  }, "snapshot")
}
