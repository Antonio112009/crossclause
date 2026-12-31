// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { draftWriteIdentity } from "@/app/_identity"
import type { PlaybookCommand, PlaybookResult } from "@/lib/agent-playbooks"
import type { PlanTarget } from "@/lib/chat-review-plan"
import { managePlaybooks } from "@/server/agent-playbooks"
import { validUuid } from "@/server/organisations"

export async function playbooks(target: PlanTarget, actorId: string, command: PlaybookCommand): Promise<PlaybookResult> {
  if (!target || typeof target !== "object" || Array.isArray(target)) return { status: "invalid" }
  const { organisationId, projectId, contractId } = target
  if (![organisationId, projectId, contractId, actorId].every(id => typeof id === "string" && validUuid(id))) {
    return { status: "invalid" }
  }
  const identity = await draftWriteIdentity(organisationId, actorId)
  if (identity.status !== "allowed") return { status: identity.status === "retry" ? "unavailable" : "denied" }
  const scope = { organisationId, projectId, contractId, actorId }
  return managePlaybooks(identity.runtime.applicationPool, scope, identity.runtime.secret, command)
    .catch(() => ({ status: "unavailable" as const }))
}
