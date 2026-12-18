// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { revalidatePath } from "next/cache"
import { writableOrganisationIdentity } from "@/app/_identity"
import { revokeOrganisationMember, validUuid } from "@/server/organisations"

export async function removeOrganisationMember(organisationId: string, accountId: string, version: string, requestId: string,
  _previous: "failed" | null): Promise<"failed" | null> {
  if (![organisationId, accountId, requestId].every(validUuid)) return "failed"
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return "failed"
  const removed = await revokeOrganisationMember(identity.runtime.applicationPool, {
    organisationId, actorId: identity.actor.id,
  }, { accountId, version, requestId }).catch(() => false)
  if (!removed) return "failed"
  revalidatePath(`/workspace/${organisationId}/members`)
  return null
}
