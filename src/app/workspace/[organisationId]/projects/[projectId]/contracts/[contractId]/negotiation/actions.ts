// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { writableOrganisationIdentity } from "@/app/_identity"
import type { NegotiationOffer, NegotiationRequest, NegotiationResult } from "@/lib/negotiation"
import type { ContractScope } from "@/server/contracts"
import { negotiationsEnabled, proposeNegotiation, readNegotiation, reviewNegotiation } from "@/server/negotiation"
import { validUuid } from "@/server/organisations"

async function editor(scope: ContractScope) {
  if (!negotiationsEnabled() || !scope || ![scope.organisationId, scope.projectId, scope.contractId, scope.actorId]
    .every(id => typeof id === "string" && validUuid(id))) return
  const identity = await writableOrganisationIdentity(scope.organisationId)
  if (identity?.actor.id === scope.actorId) return identity.runtime
}

export async function sentVersion(scope: ContractScope, sent: number) {
  const runtime = await editor(scope)
  if (!runtime) return null
  const result = await readNegotiation(runtime.applicationPool, scope, sent).catch(() => null)
  return result?.base ?? null
}

export async function analyseReturn(scope: ContractScope, request: NegotiationRequest, approval?: string): Promise<NegotiationResult> {
  const runtime = await editor(scope)
  if (!runtime) return { status: "denied" }
  return reviewNegotiation(runtime.applicationPool, scope, runtime.secret, request, approval)
    .catch(() => ({ status: approval ? "uncertain" as const : "unavailable" as const }))
}

export async function shareOffer(scope: ContractScope, offer: NegotiationOffer) {
  const runtime = await editor(scope)
  if (!runtime) return { status: "unavailable" as const }
  return proposeNegotiation(runtime.applicationPool, scope, offer).catch(() => ({ status: "unavailable" as const }))
}
