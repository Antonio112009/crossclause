// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { writableOrganisationIdentity } from "@/app/_identity"
import { validUuid } from "@/server/organisations"
import { runModelQuestion } from "@/server/model-chat"
import type { ResearchSnapshot } from "@/lib/legal-research"
import type { ModelChatOptions, ModelQuestion, ModelResult } from "@/lib/model-chat"

export async function askModel(
  target: Pick<ModelChatOptions, "organisationId" | "projectId" | "contractId">, question: ModelQuestion, approval?: string, snapshot?: ResearchSnapshot,
): Promise<ModelResult> {
  if (!target || typeof target !== "object") return { status: "denied" }
  const { organisationId, projectId, contractId } = target
  if (![organisationId, projectId, contractId].every(id => typeof id === "string" && validUuid(id))) return { status: "denied" }
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return { status: "denied" }
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  return runModelQuestion(identity.runtime.applicationPool, scope, identity.runtime.secret, question, approval, snapshot)
    .catch(() => ({ status: "unavailable" as const }))
}
