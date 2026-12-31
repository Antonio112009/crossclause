// SPDX-License-Identifier: AGPL-3.0-only
import { notFound } from "next/navigation"
import { workspaceIdentity } from "@/app/_identity"
import { WorkspaceShell } from "@/app/workspace/_shell"
import { IdentityUnavailable } from "@/components/identity-shell"
import { documentConversationsEnabled } from "@/server/chat-enabled"
import { readOrganisation, validUuid } from "@/server/organisations"
import { TaskCentre } from "./task-centre"

export default async function TasksPage({ params }: { params: Promise<{ organisationId: string }> }) {
  const { organisationId } = await params
  if (!documentConversationsEnabled() || !validUuid(organisationId)) notFound()
  const identity = await workspaceIdentity(organisationId, `/workspace/${organisationId}/tasks`)
  if (!identity) return <IdentityUnavailable />
  const actorId = identity.actor.id
  const organisation = await readOrganisation(identity.runtime.applicationPool, { actorId, organisationId }).catch(() => undefined)
  if (organisation === undefined) return <IdentityUnavailable />
  if (!organisation || !["owner", "editor"].includes(organisation.role)) notFound()

  return <WorkspaceShell organisationId={organisationId} overview>
    <TaskCentre key={actorId + organisationId} organisationId={organisationId} actorId={actorId} />
  </WorkspaceShell>
}
