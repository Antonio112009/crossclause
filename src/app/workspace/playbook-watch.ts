// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { writableOrganisationIdentity } from "@/app/_identity"
import type { PlanTarget } from "@/lib/chat-review-plan"
import type { WatchCommand, WatchResult } from "@/lib/playbook-enforcement"
import { validUuid } from "@/server/organisations"
import { managePlaybookWatch } from "@/server/playbook-watch"

export async function playbookWatch(target: PlanTarget, actorId: string, command: WatchCommand): Promise<WatchResult> {
  if (!target || typeof target !== "object" || Array.isArray(target)) return { status: "denied" }
  const { organisationId, projectId, contractId } = target
  if (![organisationId, projectId, contractId, actorId].every(id => typeof id === "string" && validUuid(id))) {
    return { status: "denied" }
  }
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity || identity.actor.id !== actorId) return { status: "denied" }
  return managePlaybookWatch(identity.runtime.applicationPool, { organisationId, projectId, contractId, actorId },
    identity.runtime.secret, identity.factorConfirmed, command).catch(() => ({ status: "unavailable" }))
}
