// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { writableOrganisationIdentity } from "@/app/_identity"
import type { DealDecision, DealPlan, DealRequest, DealResult, DealSaved } from "@/lib/deal-consistency"
import type { ContractScope } from "@/server/contracts"
import { dealScope, loadDeal, loadDealVersion, reviewDeal } from "@/server/deal-consistency"
import { decideDeal, planDeal } from "@/server/deal-resolution"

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

export async function proposeDeal(scope: ContractScope, ticket: string, selected: number[], approval?: string): Promise<DealPlan> {
  const runtime = await editor(scope)
  if (!runtime) return { status: "denied" }
  return planDeal(runtime.applicationPool, scope, runtime.secret, ticket, selected, approval)
    .catch(() => ({ status: approval ? "uncertain" as const : "unavailable" as const }))
}

export async function saveDealDecision(scope: ContractScope, input: DealDecision): Promise<DealSaved> {
  const runtime = await editor(scope)
  if (!runtime) return { status: "denied" }
  return decideDeal(runtime.applicationPool, scope, runtime.secret, input).catch(() => ({ status: "uncertain" as const }))
}
