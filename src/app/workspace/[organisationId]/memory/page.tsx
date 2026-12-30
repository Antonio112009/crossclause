// SPDX-License-Identifier: AGPL-3.0-only
import { notFound } from "next/navigation"
import { workspaceIdentity } from "@/app/_identity"
import { WorkspaceShell } from "@/app/workspace/_shell"
import { IdentityUnavailable } from "@/components/identity-shell"
import { MemoryDashboard } from "@/components/memory-dashboard"
import { readMemoryDashboard } from "@/server/memory-dashboard"
import { validUuid } from "@/server/organisations"

export default async function MemoryPage({ params }: { params: Promise<{ organisationId: string }> }) {
  const { organisationId } = await params
  if (!validUuid(organisationId)) notFound()
  const identity = await workspaceIdentity(organisationId)
  if (!identity) return <IdentityUnavailable />
  const actorId = identity.actor.id
  const data = await readMemoryDashboard(identity.runtime.applicationPool, { organisationId, actorId })
    .catch(() => undefined)
  if (data === undefined) return <IdentityUnavailable />
  if (!data) notFound()
  return <WorkspaceShell organisationId={organisationId} overview>
    <MemoryDashboard key={actorId + organisationId} organisationId={organisationId} editorId={actorId} initial={data} />
  </WorkspaceShell>
}
