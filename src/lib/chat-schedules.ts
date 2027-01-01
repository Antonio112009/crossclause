// SPDX-License-Identifier: AGPL-3.0-only
import type { ClauseId } from "./contract.ts"

export type ScheduleLookup = { conversation: string; revision: number; agreementRevision: number; target?: string }
export type LinkedSchedule = {
  target: string
  title: string
  snapshot: string
  revision: number
  head: number
  agreements: string[]
}
export type ScheduleClause = { id: ClauseId; number: string; heading: string; text: string }
export type ScheduleResult = { schedules: LinkedSchedule[] } | { schedule: LinkedSchedule; clauses: ScheduleClause[] }
export type LoadSchedules = (input: ScheduleLookup, signal: AbortSignal) => Promise<ScheduleResult>

export function schedulesBody({ conversation, revision, agreementRevision, target }: ScheduleLookup) {
  return JSON.stringify({ action: "schedules", conversation, revision, agreementRevision, target })
}
