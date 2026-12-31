// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { writableOrganisationIdentity } from "@/app/_identity"
import type { ProposalRoot, ProposalImpactResult } from "@/lib/proposal-impact"
import type { SemanticDecisionResult, SemanticImpactResult, SemanticRemoval, SemanticRequest } from "@/lib/semantic-impact"
import { validUuid } from "@/server/organisations"
import { readProposalImpact } from "@/server/proposal-impact"
import { runSemanticImpact } from "@/server/semantic-impact"
import { decideSemanticLink as saveDecision, removeSemanticLink as withdraw } from "@/server/semantic-links"

async function authorise(organisationId: string, editorId: string) {
  if (![organisationId, editorId].every(id => typeof id === "string" && validUuid(id))) return null
  const identity = await writableOrganisationIdentity(organisationId)
  return identity?.actor.id === editorId ? identity : null
}

export async function decideSemanticLink(organisationId: string, editorId: string, ticket: string,
  decision: "confirm" | "reject"): Promise<SemanticDecisionResult> {
  const identity = await authorise(organisationId, editorId)
  if (!identity) return { status: "denied" }
  return saveDecision(identity.runtime.applicationPool, { organisationId, actorId: identity.actor.id },
    identity.runtime.secret, ticket, decision).catch(() => ({ status: "unavailable" as const }))
}

export async function removeSemanticLink(organisationId: string, editorId: string, id: string): Promise<SemanticRemoval> {
  const identity = await authorise(organisationId, editorId)
  if (!identity) return { status: "denied" }
  return withdraw(identity.runtime.applicationPool, { organisationId, actorId: identity.actor.id }, id)
    .catch(() => ({ status: "unavailable" as const }))
}

export async function inspectProposal(organisationId: string, editorId: string, roots: ProposalRoot[]): Promise<ProposalImpactResult> {
  if (![organisationId, editorId].every(id => typeof id === "string" && validUuid(id))) return { status: "invalid" }
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity || identity.actor.id !== editorId) return { status: "unavailable" }
  return readProposalImpact(identity.runtime.applicationPool, { organisationId, actorId: identity.actor.id }, roots)
    .catch(() => ({ status: "unavailable" as const }))
}

export async function inspectSemanticImpact(organisationId: string, editorId: string, request: SemanticRequest,
  approval?: string): Promise<SemanticImpactResult> {
  if (![organisationId, editorId].every(id => typeof id === "string" && validUuid(id))) return { status: "invalid" }
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity || identity.actor.id !== editorId) return { status: "denied" }
  return runSemanticImpact(identity.runtime.applicationPool, { organisationId, actorId: identity.actor.id },
    identity.runtime.secret, request, approval).catch(() => ({
      status: approval === undefined ? "unavailable" as const : "uncertain" as const,
    }))
}
