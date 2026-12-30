// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { writableOrganisationIdentity } from "@/app/_identity"
import type { ReviewDecision, ReviewDecisionResult } from "@/lib/contract-review"
import type { ConfirmedDraft, StoredDraft } from "@/lib/draft-save"
import { readContractUpdate } from "@/server/contracts"
import { validUuid } from "@/server/organisations"
import { decideReviewFinding } from "@/server/review-decisions"

export async function confirmReviewDecision(target: StoredDraft["agentTarget"], input: ReviewDecision):
  Promise<ReviewDecisionResult & { update?: ConfirmedDraft }> {
  if (!target || typeof target !== "object" || Array.isArray(target)) return { status: "invalid" }
  const { organisationId, projectId, contractId } = target
  if (![organisationId, projectId, contractId].every(id => typeof id === "string" && validUuid(id))) return { status: "invalid" }
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return { status: "unavailable" }
  const pool = identity.runtime.applicationPool
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  const result = await decideReviewFinding(pool, scope, input).catch(() => ({ status: "unavailable" } as const))
  if (result.status !== "saved" || !result.revision) return result
  const latest = await readContractUpdate(pool, scope, input.revision).catch(() => null)
  return latest?.canEdit ? { ...result, update: latest.update } : result
}
