// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { writableOrganisationIdentity } from "@/app/_identity"
import type { DealRequest, DealResult } from "@/lib/deal-consistency"
import type { ContractScope } from "@/server/contracts"
import { dealScope, loadDeal, loadDealVersion, reviewDeal } from "@/server/deal-consistency"

async function editor(scope: ContractScope) {
  if (!dealScope(scope)) return
  const identity = await writableOrganisationIdentity(scope.organisationId)
  if (identity?.actor.id === scope.actorId) return identity.runtime
}

export async function refreshDeal(scope: ContractScope) {
  const runtime = await editor(scope)
  return runtime ? loadDeal(runtime.applicationPool, scope).catch(() => null) : null
}

export async function inspectVersion(scope: ContractScope, id: string, revision: number) {
  const runtime = await editor(scope)
  return runtime ? loadDealVersion(runtime.applicationPool, scope, id, revision).catch(() => null) : null
}

export async function compareDeal(scope: ContractScope, request: DealRequest, approval?: string): Promise<DealResult> {
  const runtime = await editor(scope)
  if (!runtime) return { status: "denied" }
  return reviewDeal(runtime.applicationPool, scope, runtime.secret, request, approval)
    .catch(() => ({ status: approval ? "uncertain" as const : "unavailable" as const }))
}
