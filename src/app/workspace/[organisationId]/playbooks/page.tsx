// SPDX-License-Identifier: AGPL-3.0-only
import { notFound } from "next/navigation"
import { workspaceIdentity } from "@/app/_identity"
import { WorkspaceShell } from "@/app/workspace/_shell"
import { IdentityUnavailable } from "@/components/identity-shell"
import { documentConversationsEnabled } from "@/server/chat-enabled"
import { validUuid } from "@/server/organisations"
import { readAgreementReview, readPlaybookDashboard } from "@/server/playbook-dashboard"
import { PlaybookDashboard } from "./dashboard"

export default async function PlaybooksPage({ params, searchParams }: {
  params: Promise<{ organisationId: string }>
  searchParams: Promise<Partial<Record<"book" | "project" | "agreement", string | string[]>>>
}) {
  const { organisationId } = await params
  if (!validUuid(organisationId) || !documentConversationsEnabled()) notFound()
  const { book, project, agreement } = await searchParams
  const id = typeof book === "string" && validUuid(book) ? book.toLowerCase() : undefined
  const target = id && typeof project === "string" && validUuid(project) && typeof agreement === "string" && validUuid(agreement)
    ? { projectId: project.toLowerCase(), contractId: agreement.toLowerCase() } : undefined
  const identity = await workspaceIdentity(organisationId, `/workspace/${organisationId}/playbooks` +
    (id ? "?book=" + id : "") + (target ? "&project=" + target.projectId + "&agreement=" + target.contractId : ""))
  if (!identity) return <IdentityUnavailable />
  const actorId = identity.actor.id
  const data = await readPlaybookDashboard(identity.runtime.applicationPool, { organisationId, actorId }, identity.runtime.secret)
    .catch(() => undefined)
  if (data === undefined) return <IdentityUnavailable />
  if (!data) notFound()
  const current = data.books.find(b => b.id === id)
  const detail = target && current ? await readAgreementReview(identity.runtime.applicationPool, { organisationId, actorId },
    identity.runtime.secret, { ...target, playbook: { id: current.id, version: current.version } }).catch(() => null) : undefined
  if (target && !detail) notFound()
  return <WorkspaceShell organisationId={organisationId} overview>
    <PlaybookDashboard key={actorId + organisationId + id + target?.projectId + target?.contractId}
      organisationId={organisationId} actorId={actorId} initial={data} initialBook={id} initialDetail={detail ?? undefined} />
  </WorkspaceShell>
}
