// SPDX-License-Identifier: AGPL-3.0-only
import { notFound } from "next/navigation"
import { workspaceIdentity } from "@/app/_identity"
import { WorkspaceShell } from "@/app/workspace/_shell"
import { IdentityUnavailable } from "@/components/identity-shell"
import { documentConversationsEnabled } from "@/server/chat-enabled"
import { validUuid } from "@/server/organisations"
import { readPlaybookDashboard } from "@/server/playbook-dashboard"
import { PlaybookDashboard } from "./dashboard"

export default async function PlaybooksPage({ params, searchParams }: {
  params: Promise<{ organisationId: string }>; searchParams: Promise<{ book?: string | string[] }>
}) {
  const { organisationId } = await params
  if (!validUuid(organisationId) || !documentConversationsEnabled()) notFound()
  const { book } = await searchParams
  const id = typeof book === "string" && validUuid(book) ? book.toLowerCase() : undefined
  const identity = await workspaceIdentity(organisationId, `/workspace/${organisationId}/playbooks` + (id ? "?book=" + id : ""))
  if (!identity) return <IdentityUnavailable />
  const actorId = identity.actor.id
  const data = await readPlaybookDashboard(identity.runtime.applicationPool, { organisationId, actorId }, identity.runtime.secret)
    .catch(() => undefined)
  if (data === undefined) return <IdentityUnavailable />
  if (!data) notFound()
  return <WorkspaceShell organisationId={organisationId} overview>
    <PlaybookDashboard key={actorId + organisationId + id} organisationId={organisationId} actorId={actorId}
      initial={data} initialBook={id} />
  </WorkspaceShell>
}
