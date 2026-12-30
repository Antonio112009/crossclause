// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { writableOrganisationIdentity } from "@/app/_identity"
import type { NegotiationOffer, NegotiationRequest, NegotiationResult } from "@/lib/negotiation"
import type { LedgerResult, PolicyInput, RoundInput, StrategyRequest, StrategyResult } from "@/lib/negotiation-history"
import { historyList, historyOpen, readHistory, recordRound, setRedLines } from "@/server/negotiation-history"
import { assessStrategy } from "@/server/negotiation-strategy"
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

export async function refreshLedger(scope: ContractScope) {
  const runtime = await editor(scope)
  return runtime ? readHistory(runtime.applicationPool, scope).catch(() => null) : null
}

export async function pastRounds(scope: ContractScope, before?: number) {
  const runtime = await editor(scope)
  return runtime ? historyList(runtime.applicationPool, scope, before).catch(() => null) : null
}

export async function roundDetails(scope: ContractScope, number: number) {
  const runtime = await editor(scope)
  return runtime ? historyOpen(runtime.applicationPool, scope, number).catch(() => null) : null
}

export async function saveRound(scope: ContractScope, input: RoundInput): Promise<LedgerResult> {
  const runtime = await editor(scope)
  if (!runtime) return { status: "denied" }
  return recordRound(runtime.applicationPool, scope, input).catch(() => ({ status: "unavailable" as const }))
}

export async function saveRules(scope: ContractScope, input: PolicyInput): Promise<LedgerResult> {
  const runtime = await editor(scope)
  if (!runtime) return { status: "denied" }
  return setRedLines(runtime.applicationPool, scope, input).catch(() => ({ status: "unavailable" as const }))
}

export async function checkStrategy(scope: ContractScope, request: StrategyRequest, approval?: string): Promise<StrategyResult> {
  const runtime = await editor(scope)
  if (!runtime) return { status: "denied" }
  return assessStrategy(runtime.applicationPool, scope, runtime.secret, request, approval)
    .catch(() => ({ status: approval ? "uncertain" as const : "unavailable" as const }))
}
