// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { writableOrganisationIdentity } from "@/app/_identity"
import { isClauseId } from "@/lib/contract"
import { contractLink } from "@/lib/contract-links"
import { saveContract } from "@/server/contracts"
import { validUuid } from "@/server/organisations"

type InclusionFailure = "unavailable" | "changed"

export async function insertBankDetails(organisationId: string, projectId: string, contractId: string, revision: number,
  version: number, requestId: string, _previous: InclusionFailure | null, form: FormData): Promise<InclusionFailure | null> {
  const clause = form.get("clause")
  if (![organisationId, projectId, contractId, requestId].every(validUuid) || !isClauseId(clause) ||
    form.get("confirm") !== "yes") return "unavailable"

  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity?.factorConfirmed) return "unavailable"
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  const result = await saveContract(identity.runtime.applicationPool, scope,
    { requestId, base: revision, bankDetails: { version, clause } }).catch(() => undefined)
  if (result?.status === "conflict") return "changed"
  if (result?.status !== "saved") return "unavailable"

  const contract = `/workspace/${organisationId}/projects/${projectId}/contracts/${contractId}`
  revalidatePath(contract)
  revalidatePath(contract + "/versions")
  redirect(contractLink(contract, { clause }))
}
