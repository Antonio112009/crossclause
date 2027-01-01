// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { draftWriteIdentity } from "@/app/_identity"
import type { PlanTarget } from "@/lib/chat-review-plan"
import type { RepairDecision, RepairDecisionResult, RepairRequest, RepairResult } from "@/lib/playbook-enforcement"
import { validUuid } from "@/server/organisations"
import { decidePlaybookRepair as commitRepair, runPlaybookRepair } from "@/server/playbook-repair"

async function editor(target: PlanTarget, actorId: string) {
  if (!target || typeof target !== "object" || Array.isArray(target)) return { status: "invalid" } as const
  const { organisationId, projectId, contractId } = target
  if (![organisationId, projectId, contractId, actorId].every(id => typeof id === "string" && validUuid(id))) {
    return { status: "invalid" } as const
  }
  const identity = await draftWriteIdentity(organisationId, actorId)
  if (identity.status !== "allowed") return { status: identity.status === "retry" ? "unavailable" : "denied" } as const
  const scope = { organisationId, projectId, contractId, actorId }
  return { status: "allowed", pool: identity.runtime.applicationPool, secret: identity.runtime.secret, scope } as const
}

export async function playbookRepair(target: PlanTarget, actorId: string, request: RepairRequest,
  approval?: string): Promise<RepairResult> {
  const access = await editor(target, actorId)
  if (access.status !== "allowed") return access
  return runPlaybookRepair(access.pool, access.scope, access.secret, request, approval)
    .catch(() => ({ status: approval === undefined ? "unavailable" as const : "uncertain" as const }))
}

export async function decidePlaybookRepair(target: PlanTarget, actorId: string, decision: RepairDecision): Promise<RepairDecisionResult> {
  const access = await editor(target, actorId)
  if (access.status !== "allowed") return access
  return commitRepair(access.pool, access.scope, access.secret, decision).catch(() => ({ status: "unavailable" as const }))
}
