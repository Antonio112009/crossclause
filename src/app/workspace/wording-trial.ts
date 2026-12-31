// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { writableOrganisationIdentity } from "@/app/_identity"
import type { OptionRequest, OptionResult } from "@/lib/wording-options"
import type { TrialRequest, TrialResult } from "@/lib/wording-trial"
import { validUuid } from "@/server/organisations"
import { runWordingOptions, runWordingTrial } from "@/server/wording-trial"

async function reviewer(organisationId: string, actorId: string) {
  if (![organisationId, actorId].every(id => typeof id === "string" && validUuid(id))) return "invalid"
  const identity = await writableOrganisationIdentity(organisationId)
  if (identity?.actor.id !== actorId) return "denied"
  return [identity.runtime.applicationPool, { organisationId, actorId: identity.actor.id }, identity.runtime.secret] as const
}

function failure(approval?: string) {
  return { status: approval === undefined ? "unavailable" as const : "uncertain" as const }
}

export async function inspectWordingTrial(organisationId: string, actorId: string, request: TrialRequest,
  approval?: string): Promise<TrialResult> {
  const access = await reviewer(organisationId, actorId)
  if (typeof access === "string") return { status: access }
  return runWordingTrial(...access, request, approval).catch(() => failure(approval))
}

export async function inspectWordingOptions(organisationId: string, actorId: string, request: OptionRequest,
  approval?: string): Promise<OptionResult> {
  const access = await reviewer(organisationId, actorId)
  if (typeof access === "string") return { status: access }
  return runWordingOptions(...access, request, approval).catch(() => failure(approval))
}
