// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { randomUUID } from "node:crypto"
import { revalidatePath } from "next/cache"
import { getTranslations } from "next-intl/server"
import { writableOrganisationIdentity } from "@/app/_identity"
import { accountEmail } from "@/server/credentials"
import { validUuid } from "@/server/organisations"
import { invitationRole, issueProjectInvitation, revokeProjectInvitation } from "@/server/project-invitations"
import { revokeProjectAccess } from "@/server/project-access"

type IssueState = {
  requestId: string
  message?: string
  invitation?: { id: string; link: string; email: string; expiresAt: string }
}

export async function inviteToProject(organisationId: string, projectId: string, previous: IssueState, form: FormData): Promise<IssueState> {
  const t = await getTranslations("projectPeople.errors")
  const { requestId } = previous
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity || ![organisationId, projectId, requestId].every(validUuid)) {
    return { requestId, message: t("unverifiedInvitation") }
  }
  const email = accountEmail(form.get("email"))
  const role = invitationRole(form.get("role"))
  if (!email || !role) return { requestId, message: t("invalid") }

  const { runtime, actor: { id: actorId } } = identity
  const invite = await issueProjectInvitation(runtime.applicationPool, runtime.secret, { actorId, organisationId, projectId }, {
    id: requestId, email, role,
  }).catch(() => null)
  if (!invite) return { requestId, message: t("createFailed") }
  revalidatePath(`/workspace/${organisationId}/projects/${projectId}/people`)
  return {
    requestId: randomUUID(),
    invitation: { id: requestId, link: `${runtime.origin}/invite#${invite.token}`, email, expiresAt: invite.expiresAt.toISOString() },
  }
}

export async function revokeInvitation(organisationId: string, projectId: string, invitationId: string) {
  const t = await getTranslations("projectPeople.errors")
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity || ![organisationId, projectId, invitationId].every(validUuid)) return t("unverifiedInvitation")
  const revoked = await revokeProjectInvitation(identity.runtime.applicationPool, {
    actorId: identity.actor.id, organisationId, projectId,
  }, invitationId).catch(() => false)
  if (!revoked) return t("revokeFailed")
  revalidatePath(`/workspace/${organisationId}/projects/${projectId}/people`)
  return null
}

export async function removeProjectAccess(organisationId: string, projectId: string, accountId: string, version: string) {
  const t = await getTranslations("projectPeople.errors")
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity || ![organisationId, projectId, accountId].every(validUuid)) return t("unverified")
  const { runtime, actor: { id: actorId } } = identity
  const revoked = await revokeProjectAccess(runtime.applicationPool, { actorId, organisationId, projectId }, accountId, version)
    .catch(() => false)
  if (!revoked) return t("removeFailed")
  revalidatePath(`/workspace/${organisationId}/projects/${projectId}/people`)
  return null
}
