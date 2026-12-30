// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { writableOrganisationIdentity } from "@/app/_identity"
import type { ExperienceCommand, ExperienceResponse } from "@/lib/company-experience"
import { manageCompanyExperience } from "@/server/company-experience"
import { validUuid } from "@/server/organisations"

export async function companyExperience(organisationId: string, projectId: string, contractId: string,
  command: ExperienceCommand): Promise<ExperienceResponse> {
  if (![organisationId, projectId, contractId].every(id => typeof id === "string" && validUuid(id))) return { status: "denied" }
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return { status: "denied" }
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  return manageCompanyExperience(identity.runtime.applicationPool, scope, command)
    .catch(() => ({ status: "unavailable" as const }))
}
