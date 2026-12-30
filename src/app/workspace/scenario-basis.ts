// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { writableOrganisationIdentity } from "@/app/_identity"
import type { ScenarioBasis } from "@/lib/scenarios"
import { validUuid } from "@/server/organisations"
import { readScenarioBasis } from "@/server/scenario-basis"

export async function scenarioBasis(organisationId: string, projectId: string, contractId: string,
  baseline: number, revision: number): Promise<ScenarioBasis> {
  if (typeof organisationId !== "string" || !validUuid(organisationId)) return { status: "denied" }
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return { status: "denied" }
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  return readScenarioBasis(identity.runtime.applicationPool, scope, baseline, revision)
    .catch(() => ({ status: "unavailable" as const }))
}
