// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { draftWriteIdentity } from "@/app/_identity"
import type { PlanTarget } from "@/lib/chat-review-plan"
import type { IntelligenceRequest, IntelligenceResult } from "@/lib/playbook-intelligence"
import { validUuid } from "@/server/organisations"
import { runPlaybookIntelligence } from "@/server/playbook-intelligence"

export async function playbookIntelligence(target: PlanTarget, actorId: string, request: IntelligenceRequest,
  approval?: string): Promise<IntelligenceResult> {
  if (!target || typeof target !== "object" || Array.isArray(target)) return { status: "invalid" }
  const { organisationId, projectId, contractId } = target
  if (![organisationId, projectId, contractId, actorId].every(id => typeof id === "string" && validUuid(id))) {
    return { status: "invalid" }
  }
  const identity = await draftWriteIdentity(organisationId, actorId)
  if (identity.status !== "allowed") return { status: identity.status === "retry" ? "unavailable" : "denied" }
  const scope = { organisationId, projectId, contractId, actorId }
  return runPlaybookIntelligence(identity.runtime.applicationPool, scope, identity.runtime.secret, request, approval)
    .catch(() => ({ status: approval === undefined ? "unavailable" as const : "uncertain" as const }))
}
