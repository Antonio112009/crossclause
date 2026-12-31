// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { writableOrganisationIdentity } from "@/app/_identity"
import type { BatchRequest, BatchResponse } from "@/lib/memory-dashboard"
import type { ImpactOperation, ImpactResponse } from "@/lib/memory-impact"
import { runMemoryBatch } from "@/server/memory-batch"
import { runMemoryImpact } from "@/server/memory-impact"
import { readMemoryDashboard } from "@/server/memory-dashboard"
import { validUuid } from "@/server/organisations"

async function authorise(organisationId: string, editorId: string) {
  if (typeof organisationId !== "string" || !validUuid(organisationId)) return null
  const identity = await writableOrganisationIdentity(organisationId)
  return identity && identity.actor.id === editorId ? identity : null
}

export async function reloadDashboard(organisationId: string, editorId: string) {
  const identity = await authorise(organisationId, editorId)
  if (!identity) return null
  return readMemoryDashboard(identity.runtime.applicationPool, { organisationId, actorId: identity.actor.id })
}

export async function checkImpact(organisationId: string, editorId: string, operation: ImpactOperation): Promise<ImpactResponse> {
  const identity = await authorise(organisationId, editorId)
  if (!identity) return { status: "denied" }
  return runMemoryImpact(identity.runtime.applicationPool, { organisationId, actorId: identity.actor.id },
    identity.runtime.secret, operation).catch(() => ({
      status: operation?.action === "analyse" && operation.approval !== undefined ? "uncertain" as const : "unavailable" as const,
    }))
}

export async function recheck(organisationId: string, editorId: string, request: BatchRequest): Promise<BatchResponse> {
  const identity = await authorise(organisationId, editorId)
  if (!identity) return { status: "blocked", reason: "denied" }
  return runMemoryBatch(identity.runtime.applicationPool, { organisationId, actorId: identity.actor.id },
    identity.runtime.secret, request)
}
