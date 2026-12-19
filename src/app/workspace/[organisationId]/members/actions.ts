// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { revalidatePath } from "next/cache"
import { writableOrganisationIdentity } from "@/app/_identity"
import { changeOrganisationMemberRole, restoreOrganisationMember, revokeOrganisationMember, validUuid, type MemberRoleChangeResult } from "@/server/organisations"
import { projectEventCursor } from "@/server/project-access-events"

export async function saveOrganisationMemberRole(organisationId: string, accountId: string, version: string, roleEvent: string,
  requestId: string, _previous: Exclude<MemberRoleChangeResult, "saved"> | null, form: FormData): Promise<Exclude<MemberRoleChangeResult, "saved"> | null> {
  if (![organisationId, accountId, requestId].every(validUuid)) return "unavailable"
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return "unavailable"
  const result = await changeOrganisationMemberRole(identity.runtime.applicationPool, {
    organisationId, actorId: identity.actor.id,
  }, { accountId, version, roleEvent, requestId, role: form.get("role") }).catch(() => "unavailable" as const)
  if (result !== "saved") return result
  revalidatePath(`/workspace/${organisationId}/members`)
  return null
}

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

export async function restoreRemovedOrganisationMember(organisationId: string, eventId: string, requestId: string,
  _previous: "failed" | null): Promise<"failed" | null> {
  const removalId = projectEventCursor(eventId)
  if (!removalId || ![organisationId, requestId].every(validUuid)) return "failed"
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return "failed"
  const restored = await restoreOrganisationMember(identity.runtime.applicationPool, {
    organisationId, actorId: identity.actor.id,
  }, { removalId, requestId }).catch(() => false)
  if (!restored) return "failed"
  revalidatePath(`/workspace/${organisationId}/members`)
  return null
}
