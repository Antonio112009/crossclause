// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { writableOrganisationIdentity } from "@/app/_identity"
import type { SemanticDecision, SemanticDecisionResponse, SemanticRequest, SemanticResponse } from "@/lib/semantic-scenario"
import { decideScenario } from "@/server/scenario-decisions"
import { runSemanticReview } from "@/server/semantic-review"
import { validUuid } from "@/server/organisations"

async function author(organisationId: string, projectId: string, contractId: string) {
  if (![organisationId, projectId, contractId].every(id => typeof id === "string" && validUuid(id))) return
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return
  return { scope: { organisationId, projectId, contractId, actorId: identity.actor.id }, runtime: identity.runtime }
}

export async function reviewScenario(
  organisationId: string, projectId: string, contractId: string, request: SemanticRequest, approval?: string,
): Promise<SemanticResponse> {
  const identity = await author(organisationId, projectId, contractId)
  if (!identity) return { status: "denied" }
  return runSemanticReview(identity.runtime.applicationPool, identity.scope, identity.runtime.secret, request, approval)
    .catch(() => ({ status: approval ? "uncertain" as const : "unavailable" as const }))
}

export async function confirmScenarioDecision(
  organisationId: string, projectId: string, contractId: string, input: SemanticDecision,
): Promise<SemanticDecisionResponse> {
  const identity = await author(organisationId, projectId, contractId)
  if (!identity) return { status: "denied" }
  return decideScenario(identity.runtime.applicationPool, identity.scope, identity.runtime.secret, input)
    .catch(() => ({ status: "unavailable" as const }))
}
