// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { writableOrganisationIdentity } from "@/app/_identity"
import type { ClauseId } from "@/lib/contract"
import { contractLink } from "@/lib/contract-links"
import { decideClauseProposals, reviewClauseProposalChoices, type ProposalChoice } from "@/server/clause-proposal-decisions"
import { validUuid } from "@/server/organisations"

type PreviewChoice = ProposalChoice & {
  number: number; clause: ClauseId; title: string; original: string; replacement: string; expectedEffect: string
}
export type DecisionFormState =
  | { status: "ready"; choices: PreviewChoice[] }
  | { status: "unavailable" | "invalid" | "stale" }
  | { status: "conflict"; changed: number[]; overlapping: number[] }
  | null

export async function reviewOrConfirmProposals(
  organisationId: string, projectId: string, contractId: string, clause: ClauseId, revision: number, batchId: string,
  previous: DecisionFormState, form: FormData,
): Promise<DecisionFormState> {
  if (![organisationId, projectId, contractId, batchId].every(validUuid)) return { status: "invalid" }
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return { status: "unavailable" }
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  const pool = identity.runtime.applicationPool
  if (form.get("intent") === "confirm") {
    if (previous?.status !== "ready") return { status: "invalid" }
    const result = await decideClauseProposals(pool, scope, { revision, batchId, choices: previous.choices })
      .catch(() => ({ status: "unavailable" } as const))
    if (result.status !== "saved") return result
    const path = `/workspace/${organisationId}/projects/${projectId}/contracts/${contractId}/proposals`
    revalidatePath(path)
    redirect(contractLink(path, { clause }) + "#proposal-" + previous.choices[0].number)
  }

  const choices: ProposalChoice[] = []
  for (const [key, status] of form.entries()) {
    if (!key.startsWith("decision.") || status === "") continue
    const id = key.slice("decision.".length)
    const reason = form.get("reason." + id)
    if (!validUuid(id) || (status !== "accepted" && status !== "held" && status !== "rejected") ||
      (reason !== null && typeof reason !== "string")) return { status: "invalid" }
    choices.push({ id, status, reason })
  }

  const review = await reviewClauseProposalChoices(pool, scope, revision, choices)
    .catch(() => ({ status: "unavailable" } as const))
  if (review.status !== "ready") return review
  const requested = new Map(choices.map(choice => [choice.id, choice]))
  return { status: "ready", choices: review.candidates.map(candidate => {
    const choice = requested.get(candidate.id)
    if (!choice) throw Error("A proposal decision is missing")
    const { number, clause, title, original, replacement, expectedEffect } = candidate
    return { ...choice, number, clause, title, original, replacement, expectedEffect }
  }) }
}
