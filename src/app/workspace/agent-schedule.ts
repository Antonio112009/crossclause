// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { draftWriteIdentity, writableOrganisationIdentity } from "@/app/_identity"
import type { SchedulePreview, ScheduleResult, ScheduleSettings, ScheduleSummary } from "@/lib/agent-schedule"
import type { PlanTarget, ReviewPlanRequest } from "@/lib/chat-review-plan"
import { decideAgentSchedule, disableAgentSchedule, listAgentSchedules, previewAgentSchedule, saveAgentSchedule } from "@/server/agent-schedule"
import { validUuid } from "@/server/organisations"

const uuid = (id: unknown) => typeof id === "string" && validUuid(id)
const denied = { status: "denied" } as const
const unavailable = { status: "unavailable" } as const

async function runtime(organisationId: string, actorId: string) {
  if (![organisationId, actorId].every(uuid)) return
  const identity = await draftWriteIdentity(organisationId, actorId)
  if (identity.status === "allowed") return identity.runtime
}

export async function listSchedules(organisationId: string, actorId: string): Promise<ScheduleSummary[] | null> {
  const app = await runtime(organisationId, actorId)
  if (!app) return null
  return listAgentSchedules(app.applicationPool, { organisationId, actorId }, app.secret).catch(() => null)
}

export async function saveSchedule(target: PlanTarget, request: ReviewPlanRequest, approval: string,
  settings: ScheduleSettings, version: number, consent: boolean): Promise<ScheduleResult> {
  if (!target || typeof target !== "object" || Array.isArray(target)) return denied
  const { organisationId, projectId, contractId } = target
  if (![organisationId, projectId, contractId].every(uuid)) return denied
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return denied
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  return saveAgentSchedule(identity.runtime.applicationPool, scope, identity.runtime.secret, identity.factorConfirmed,
    request, approval, settings, version, consent).catch(() => unavailable)
}

export async function previewSchedule(organisationId: string, actorId: string, id: string, version: number,
  pendingId?: string): Promise<SchedulePreview> {
  const app = await runtime(organisationId, actorId)
  if (!app || !uuid(id)) return denied
  return previewAgentSchedule(app.applicationPool, { organisationId, actorId }, app.secret, id, version, pendingId)
    .catch(() => unavailable)
}

export async function decideSchedule(organisationId: string, actorId: string, id: string, version: number,
  pendingId: string, approval: string | null): Promise<ScheduleResult> {
  const app = await runtime(organisationId, actorId)
  if (!app || ![id, pendingId].every(uuid)) return denied
  return decideAgentSchedule(app.applicationPool, { organisationId, actorId }, app.secret, id, version, pendingId, approval)
    .catch(() => unavailable)
}

export async function disableSchedule(organisationId: string, actorId: string, id: string, version: number): Promise<ScheduleResult> {
  const app = await runtime(organisationId, actorId)
  if (!app || !uuid(id)) return denied
  return disableAgentSchedule(app.applicationPool, { organisationId, actorId }, id, version).catch(() => unavailable)
}
