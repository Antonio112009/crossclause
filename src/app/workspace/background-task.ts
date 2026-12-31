// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { draftWriteIdentity, writableOrganisationIdentity } from "@/app/_identity"
import type { BackgroundCommand, BackgroundResult, BackgroundSubmission } from "@/lib/background-task"
import type { PlanTarget } from "@/lib/chat-review-plan"
import { changeBackgroundTask, enqueueBackgroundTask } from "@/server/background-task"
import { validUuid } from "@/server/organisations"

const uuid = (id: unknown) => typeof id === "string" && validUuid(id)

export async function submitBackgroundTask(target: PlanTarget, submission: BackgroundSubmission): Promise<BackgroundResult> {
  if (!target || typeof target !== "object" || Array.isArray(target)) return { status: "invalid" }
  const { organisationId, projectId, contractId } = target
  if (![organisationId, projectId, contractId].every(uuid)) return { status: "invalid" }
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return { status: "denied" }
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  return enqueueBackgroundTask(identity.runtime.applicationPool, scope, identity.runtime.secret,
    identity.factorConfirmed, submission).catch(() => ({ status: "uncertain" as const }))
}

export async function controlBackgroundTask(organisationId: string, actorId: string, id: string, action: BackgroundCommand) {
  if (![organisationId, actorId, id].every(uuid)) return false
  const identity = await draftWriteIdentity(organisationId, actorId)
  if (identity.status !== "allowed") return false
  return changeBackgroundTask(identity.runtime.applicationPool, { organisationId, actorId }, id, action).catch(() => false)
}
