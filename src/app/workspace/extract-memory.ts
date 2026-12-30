// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { writableOrganisationIdentity } from "@/app/_identity"
import type { ExtractionRequest, ExtractionResponse } from "@/lib/memory-extraction"
import { extractMemory } from "@/server/memory-extraction"
import { validUuid } from "@/server/organisations"

export async function reviewMemory(
  organisationId: string, projectId: string, contractId: string, editorId: string, request: ExtractionRequest,
): Promise<ExtractionResponse> {
  if (![organisationId, projectId, contractId].every(id => typeof id === "string" && validUuid(id))) return { status: "denied" }
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity || identity.actor.id !== editorId) return { status: "denied" }
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  return extractMemory(identity.runtime.applicationPool, scope, identity.runtime.secret, request)
    .catch(() => request?.approval !== undefined ? { status: "uncertain" as const } : { status: "unavailable" as const })
}
