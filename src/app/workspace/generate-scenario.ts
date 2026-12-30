// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { writableOrganisationIdentity } from "@/app/_identity"
import type { GeneratorRequest, GeneratorResponse } from "@/lib/custom-scenario"
import { runExperienceGenerator } from "@/server/experience-generator"
import { validUuid } from "@/server/organisations"

export async function generateScenario(
  organisationId: string, projectId: string, contractId: string, request: GeneratorRequest, approval?: string,
): Promise<GeneratorResponse> {
  if (![organisationId, projectId, contractId].every(id => typeof id === "string" && validUuid(id))) return { status: "denied" }
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return { status: "denied" }
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  return runExperienceGenerator(identity.runtime.applicationPool, scope, identity.runtime.secret, request, approval)
    .catch(() => ({ status: "unavailable" as const }))
}
