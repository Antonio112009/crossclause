// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { writableOrganisationIdentity } from "@/app/_identity"
import type { ProposalRoot, ProposalImpactResult } from "@/lib/proposal-impact"
import { validUuid } from "@/server/organisations"
import { readProposalImpact } from "@/server/proposal-impact"

export async function inspectProposal(organisationId: string, editorId: string, roots: ProposalRoot[]): Promise<ProposalImpactResult> {
  if (![organisationId, editorId].every(id => typeof id === "string" && validUuid(id))) return { status: "invalid" }
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity || identity.actor.id !== editorId) return { status: "unavailable" }
  return readProposalImpact(identity.runtime.applicationPool, { organisationId, actorId: identity.actor.id }, roots)
    .catch(() => ({ status: "unavailable" as const }))
}
