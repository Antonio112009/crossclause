// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { writableOrganisationIdentity } from "@/app/_identity"
import type { TaskRequest, TaskResponse } from "@/lib/agent-task"
import type { StoredDraft } from "@/lib/draft-save"
import { runAgentTask } from "@/server/agent-task"
import { readContractUpdate } from "@/server/contracts"
import { validUuid } from "@/server/organisations"

export async function executeAgentTask(target: StoredDraft["agentTarget"], request: TaskRequest,
  approval?: string): Promise<TaskResponse> {
  if (!target || typeof target !== "object" || Array.isArray(target)) return { status: "invalid" }
  const { organisationId, projectId, contractId } = target
  if (![organisationId, projectId, contractId].every(id => typeof id === "string" && validUuid(id))) return { status: "invalid" }
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return { status: "denied" }
  const pool = identity.runtime.applicationPool
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  const result = await runAgentTask(pool, scope, identity.runtime.secret, request, approval)
    .catch(() => ({ status: approval ? "uncertain" as const : "unavailable" as const }))
  if (result.status !== "saved") return result
  const latest = await readContractUpdate(pool, scope, request.revision).catch(() => null)
  return latest?.canEdit ? { ...result, update: latest.update } : result
}
