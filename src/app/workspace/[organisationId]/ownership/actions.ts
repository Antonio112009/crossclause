// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { writableOrganisationIdentity } from "@/app/_identity"
import { decideOwnershipTransfer, offerOwnershipTransfer, type OwnershipDecision } from "@/server/organisation-ownership"
import { validUuid } from "@/server/organisations"

export async function offerOrganisationOwnership(
  organisationId: string, requestId: string, _previous: "failed" | null, form: FormData,
): Promise<"failed" | null> {
  const identity = validUuid(organisationId) ? await writableOrganisationIdentity(organisationId) : null
  const recipient = form.get("recipient")
  if (!identity?.factorConfirmed || form.get("confirm") !== "yes" || typeof recipient !== "string") return "failed"
  const [recipientId, version, roleEvent, ...extra] = recipient.split(":")
  if (!recipientId || !version || !roleEvent || extra.length) return "failed"

  const offered = await offerOwnershipTransfer(identity.runtime.applicationPool, { actorId: identity.actor.id, organisationId },
    { recipientId, version, roleEvent, requestId }).catch(() => false)
  if (!offered) return "failed"
  revalidatePath(`/workspace/${organisationId}/ownership`)
  return null
}

export async function decideOrganisationOwnership(
  organisationId: string, offerId: string, decision: OwnershipDecision, requestId: string, _previous: "failed" | null,
): Promise<"failed" | null> {
  const identity = validUuid(organisationId) ? await writableOrganisationIdentity(organisationId) : null
  if (!identity?.factorConfirmed) return "failed"
  const decided = await decideOwnershipTransfer(identity.runtime.applicationPool, { actorId: identity.actor.id, organisationId },
    { id: offerId, decision, requestId }).catch(() => false)
  if (!decided) return "failed"
  const workspace = `/workspace/${organisationId}`
  revalidatePath(workspace)
  revalidatePath(workspace + "/members")
  revalidatePath(workspace + "/ownership")
  if (decision === "accepted") redirect(workspace + "/members")
  if (decision === "declined") redirect(workspace)
  return null
}
