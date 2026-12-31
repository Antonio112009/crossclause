// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { writableOrganisationIdentity } from "@/app/_identity"
import type { PlanDispatch, PlannerRequest, PlannerResponse, PlanResponse, PlanTarget, ReviewPlanRequest } from "@/lib/chat-review-plan"
import { runChatReviewPlan } from "@/server/chat-review-plan"
import { validUuid } from "@/server/organisations"
import { runReviewPlanner } from "@/server/review-planner"

async function editor(target: PlanTarget) {
  if (!target || typeof target !== "object") return
  const { organisationId, projectId, contractId } = target
  if (![organisationId, projectId, contractId].every(id => typeof id === "string" && validUuid(id))) return
  const identity = await writableOrganisationIdentity(organisationId)
  if (identity) return {
    scope: { organisationId, projectId, contractId, actorId: identity.actor.id }, runtime: identity.runtime,
  }
}

export async function planWithModel(target: PlanTarget, request: PlannerRequest, approval?: string): Promise<PlannerResponse> {
  const context = await editor(target)
  if (!context) return { status: "denied" }
  const { scope, runtime } = context
  return runReviewPlanner(runtime.applicationPool, scope, runtime.secret, request, approval)
    .catch(() => ({ status: approval ? "uncertain" as const : "unavailable" as const }))
}

export async function reviewFromChat(target: PlanTarget, request: ReviewPlanRequest, dispatch?: PlanDispatch): Promise<PlanResponse> {
  const context = await editor(target)
  if (!context) return { status: "denied" }
  const { scope, runtime } = context
  return runChatReviewPlan(runtime.applicationPool, scope, runtime.secret, request, dispatch)
    .catch(() => ({ status: dispatch ? "uncertain" as const : "unavailable" as const }))
}
