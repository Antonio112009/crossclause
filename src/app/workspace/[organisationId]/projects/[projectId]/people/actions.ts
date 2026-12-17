// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { randomUUID } from "node:crypto"
import { revalidatePath } from "next/cache"
import { headers } from "next/headers"
import { pageIdentity } from "@/app/_identity"
import { hasConfirmedFactor } from "@/server/auth"
import { accountEmail } from "@/server/credentials"
import { validUuid } from "@/server/organisations"
import { invitationRole, issueProjectInvitation, revokeProjectInvitation } from "@/server/project-invitations"
import { revokeProjectAccess } from "@/server/project-access"

type IssueState = {
  requestId: string
  message?: string
  invitation?: { id: string; link: string; email: string; expiresAt: string }
}

async function writeIdentity() {
  const identity = await pageIdentity()
  if (!identity?.session || !hasConfirmedFactor(identity.session) || (await headers()).get("origin") !== identity.runtime.origin) return null
  return { runtime: identity.runtime, actorId: identity.session.user.id }
}

export async function inviteToProject(organisationId: string, projectId: string, previous: IssueState, form: FormData): Promise<IssueState> {
  const { requestId } = previous
  const identity = await writeIdentity()
  if (!identity || ![organisationId, projectId, requestId].every(validUuid)) {
    return { requestId, message: "Could not verify this invitation." }
  }
  const email = accountEmail(form.get("email"))
  const role = invitationRole(form.get("role"))
  if (!email || !role) return { requestId, message: "Enter an email address and choose a role." }

  const { actorId, runtime } = identity
  const invite = await issueProjectInvitation(runtime.applicationPool, runtime.secret, { actorId, organisationId, projectId }, {
    id: requestId, email, role,
  }).catch(() => null)
  if (!invite) return { requestId, message: "Could not create this invitation." }
  revalidatePath(`/workspace/${organisationId}/projects/${projectId}/people`)
  return {
    requestId: randomUUID(),
    invitation: { id: requestId, link: `${runtime.origin}/invite#${invite.token}`, email, expiresAt: invite.expiresAt.toISOString() },
  }
}

export async function revokeInvitation(organisationId: string, projectId: string, invitationId: string) {
  const identity = await writeIdentity()
  if (!identity || ![organisationId, projectId, invitationId].every(validUuid)) return "Could not verify this invitation."
  const revoked = await revokeProjectInvitation(identity.runtime.applicationPool, {
    actorId: identity.actorId, organisationId, projectId,
  }, invitationId).catch(() => false)
  if (!revoked) return "This invitation could not be revoked. Refresh the list and try again."
  revalidatePath(`/workspace/${organisationId}/projects/${projectId}/people`)
  return null
}

export async function removeProjectAccess(organisationId: string, projectId: string, accountId: string, version: string) {
  const identity = await writeIdentity()
  if (!identity || ![organisationId, projectId, accountId].every(validUuid)) return "Could not verify this request."
  const { actorId, runtime } = identity
  const revoked = await revokeProjectAccess(runtime.applicationPool, { actorId, organisationId, projectId }, accountId, version)
    .catch(() => false)
  if (!revoked) return "Could not remove this access. Refresh the list and try again."
  revalidatePath(`/workspace/${organisationId}/projects/${projectId}/people`)
  return null
}
