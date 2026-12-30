// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { writableOrganisationIdentity } from "@/app/_identity"
import type { AgentDecision, AgentDecisionResult } from "@/lib/agent-edits"
import type { ConfirmedDraft, StoredDraft } from "@/lib/draft-save"
import { decideAgentEdit } from "@/server/agent-decisions"
import { readContractUpdate } from "@/server/contracts"
import { validUuid } from "@/server/organisations"

export async function confirmAgentDecision(target: StoredDraft["agentTarget"], input: AgentDecision):
  Promise<AgentDecisionResult & { update?: ConfirmedDraft }> {
  if (!target || typeof target !== "object") return { status: "invalid" }
  const { organisationId, projectId, contractId } = target
  if (![organisationId, projectId, contractId].every(id => typeof id === "string" && validUuid(id))) return { status: "invalid" }
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return { status: "unavailable" }
  const pool = identity.runtime.applicationPool
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  const result = await decideAgentEdit(pool, scope, input).catch(() => ({ status: "unavailable" } as const))
  if (result.status !== "saved" || !result.revision) return result
  // Use the same public revision envelope as live editing. Never transmit the private brief.
  const latest = await readContractUpdate(pool, scope, input.revision).catch(() => null)
  return latest?.canEdit ? { ...result, update: latest.update } : result
}
