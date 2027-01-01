// SPDX-License-Identifier: AGPL-3.0-only
import type { Playbook, PlaybookRule } from "./agent-playbooks.ts"
import type { ReasoningDepth } from "./model-chat.ts"
import type { RepairProposal, RepairRequest } from "./playbook-enforcement.ts"
import type { Assessment, PlaybookRef } from "./playbook-intelligence.ts"

export type PlaybookCheck = {
  revision: number; findings: Assessment[]; pence: number; at: string
  local?: { rule: PlaybookRule; matches: string[] }[]
}
export type PendingRepair = { proposal: RepairProposal; request: RepairRequest; expires: number }
export type RecordTarget = { projectId: string; contractId: string; playbook: PlaybookRef }
export type PlaybookRecord = RecordTarget & {
  latest?: PlaybookCheck
  previous?: PlaybookCheck
  pending?: PendingRepair
}
export type DashboardBook = Pick<Playbook, "id" | "name" | "version" | "role" | "criteria" | "goal" | "clientId">
export type Agreement = {
  contractId: string
  projectId: string
  title: string
  project: string
  revision: number
  clientIds: string[]
  canCheck: boolean
}
export type RecordSummary = RecordTarget & {
  revision?: number
  at?: string
  pendingUntil?: number
  gaps: number
  local: number
  conflicts: number
  unclear: number
  missing: number
  weaker: number[]
}
export type PlaybookDashboardData = {
  books: DashboardBook[]
  agreements: Agreement[]
  records: RecordSummary[]
}
export type AgreementReview = {
  record: PlaybookRecord
  links: Record<string, string>
  book: DashboardBook
  agreement: Agreement
  repair?: { route: string; depth: ReasoningDepth }
}
export function agreementKey({ projectId, contractId }: Pick<Agreement, "projectId" | "contractId">) {
  return projectId + "/" + contractId
}

const severity = { none: 0, low: 1, medium: 2, high: 3 }
export function lostProtection(before: Assessment | undefined, now: Assessment) {
  return !!before && now.verdict !== "supported" &&
    (before.verdict === "supported" || severity[now.severity] > severity[before.severity])
}

export function summarisePlaybook({ projectId, contractId, playbook, latest, previous, pending }: PlaybookRecord): RecordSummary {
  const findings = latest?.findings ?? []
  const prior = latest && previous && previous.revision < latest.revision ? previous.findings : []
  const weaker = findings.filter(now => lostProtection(prior.find(old => old.criterion === now.criterion), now))
  return {
    projectId, contractId, playbook, revision: latest?.revision, at: latest?.at, pendingUntil: pending?.expires,
    local: latest?.local?.length ?? 0,
    gaps: findings.filter(row => row.verdict !== "supported").length + (latest?.local?.length ?? 0),
    conflicts: findings.filter(row => row.verdict === "conflict").length,
    unclear: findings.filter(row => row.verdict === "unclear").length,
    missing: findings.filter(row => row.verdict === "missing").length,
    weaker: weaker.map(row => row.criterion),
  }
}

export const filters = ["all", "attention", "weaker", "pending", "stale", "unchecked"] as const
export type Filter = typeof filters[number]
export function playbookRows(data: PlaybookDashboardData, book: DashboardBook, time: number) {
  const byContract = new Map(data.records.filter(row => row.playbook.id === book.id && row.playbook.version === book.version)
    .map(row => [agreementKey(row), row]))
  return data.agreements.filter(row => !book.clientId || row.clientIds.includes(book.clientId)).map(agreement => {
    const record = byContract.get(agreementKey(agreement))
    const checked = record?.revision === agreement.revision
    const attention = checked && !!record?.gaps
    const weaker = checked && !!record?.weaker.length
    const pending = !!record?.pendingUntil && record.pendingUntil > time
    const stale = !!record?.revision && !checked
    const unchecked = !record?.revision
    const rank = pending ? 0 : weaker ? 1 : attention ? 2 : stale ? 3 : unchecked ? 4 : 5
    return { agreement, record, rank, flags: { all: true, attention, weaker, pending, stale, unchecked } }
  }).sort((a, b) => a.rank - b.rank)
}
export type PlaybookRow = ReturnType<typeof playbookRows>[number]
