// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { writableOrganisationIdentity } from "@/app/_identity"
import type { TrialRequest, TrialResult } from "@/lib/wording-trial"
import { validUuid } from "@/server/organisations"
import { runWordingTrial } from "@/server/wording-trial"

export async function inspectWordingTrial(organisationId: string, actorId: string, request: TrialRequest,
  approval?: string): Promise<TrialResult> {
  if (![organisationId, actorId].every(id => typeof id === "string" && validUuid(id))) return { status: "invalid" }
  const identity = await writableOrganisationIdentity(organisationId)
  if (identity?.actor.id !== actorId) return { status: "denied" }
  return runWordingTrial(identity.runtime.applicationPool, { organisationId, actorId: identity.actor.id },
    identity.runtime.secret, request, approval).catch(() => ({
      status: approval === undefined ? "unavailable" as const : "uncertain" as const,
    }))
}
