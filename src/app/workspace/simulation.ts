// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { writableOrganisationIdentity } from "@/app/_identity"
import type { ModelChatOptions } from "@/lib/model-chat"
import type { SimulationCommand, SimulationResult } from "@/lib/simulation"
import { validUuid } from "@/server/organisations"
import { runSimulation } from "@/server/simulation"

export async function simulate(
  target: Pick<ModelChatOptions, "organisationId" | "projectId" | "contractId">, command: SimulationCommand,
): Promise<SimulationResult> {
  if (!target || typeof target !== "object") return { status: "denied" }
  const { organisationId, projectId, contractId } = target
  if (![organisationId, projectId, contractId].every(id => typeof id === "string" && validUuid(id))) return { status: "denied" }
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return { status: "denied" }
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  return runSimulation(identity.runtime.applicationPool, scope, identity.runtime.secret, command)
    .catch(() => ({ status: "unavailable" as const }))
}
