// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { writableOrganisationIdentity } from "@/app/_identity"
import type { SemanticRequest, SemanticResponse } from "@/lib/semantic-scenario"
import { runSemanticReview } from "@/server/semantic-review"
import { validUuid } from "@/server/organisations"

export async function reviewScenario(
  organisationId: string, projectId: string, contractId: string, request: SemanticRequest, approval?: string,
): Promise<SemanticResponse> {
  if (![organisationId, projectId, contractId].every(id => typeof id === "string" && validUuid(id))) return { status: "denied" }
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return { status: "denied" }
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  return runSemanticReview(identity.runtime.applicationPool, scope, identity.runtime.secret, request, approval)
    .catch(() => ({ status: "unavailable" as const }))
}
