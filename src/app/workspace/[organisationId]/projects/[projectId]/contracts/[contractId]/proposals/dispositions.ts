// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { writableOrganisationIdentity } from "@/app/_identity"
import type { ClauseId } from "@/lib/contract"
import { contractRevisionNumber, proposalHistoryLink } from "@/lib/contract-links"
import { disposeClauseProposal, type ProposalDispositionResult } from "@/server/clause-proposal-dispositions"
import { validUuid } from "@/server/organisations"

type DispositionError = Exclude<ProposalDispositionResult, "saved">

export async function saveProposalDisposition(
  organisationId: string, projectId: string, contractId: string, clause: ClauseId,
  proposal: { id: string; number: number; revision: number },
  requestId: string, _previous: DispositionError | null, form: FormData,
): Promise<DispositionError> {
  if (![organisationId, projectId, contractId, proposal.id, requestId].every(validUuid)) return "invalid"
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return "unavailable"
  const outcome = form.get("outcome")
  const replacement = form.get("successor")
  const successor = replacement === null ? null : contractRevisionNumber(replacement)
  if (replacement !== null && !successor) return "invalid"

  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  const result = await disposeClauseProposal(identity.runtime.applicationPool, scope, {
    id: proposal.id, requestId, outcome, reason: form.get("reason"), successor,
  }).catch(() => "unavailable" as const)
  if (result !== "saved") return result

  const href = `/workspace/${organisationId}/projects/${projectId}/contracts/${contractId}`
  revalidatePath(href + "/proposals")
  redirect(proposalHistoryLink(href, clause, proposal.revision, proposal.number))
}
