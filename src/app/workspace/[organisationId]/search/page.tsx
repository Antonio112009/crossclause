// SPDX-License-Identifier: AGPL-3.0-only
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { workspaceIdentity } from "@/app/_identity"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { SignOutButton } from "@/components/identity-forms"
import { WorkspaceSearch } from "@/components/workspace-search"
import { readOrganisation, validUuid } from "@/server/organisations"
import { listProjects } from "@/server/projects"
import { searchOrganisation } from "./actions"

export default async function SearchPage({ params, searchParams }: {
  params: Promise<{ organisationId: string }>
  searchParams: Promise<{ project?: string | string[] }>
}) {
  const { organisationId } = await params
  if (!validUuid(organisationId)) notFound()
  const identity = await workspaceIdentity()
  if (!identity) return <IdentityUnavailable />
  const scope = { organisationId, actorId: identity.actor.id }
  const pool = identity.runtime.applicationPool
  const workspace = await Promise.all([readOrganisation(pool, scope), listProjects(pool, scope)]).catch(() => undefined)
  if (!workspace) return <IdentityUnavailable />
  const [organisation, projects] = workspace
  if (!organisation) notFound()
  const requested = (await searchParams).project
  const project = projects.find(item => item.id === requested)?.id
  if (requested !== undefined && !project) notFound()

  return <IdentityShell wide actions={<SignOutButton />}>
    <Link href={`/workspace/${organisationId}`} className="workspace-back">
      <ArrowLeft size={16} aria-hidden="true" /> {organisation.name}
    </Link>
    <header className="workspace-intro"><h1>Search {organisation.name}</h1></header>
    <WorkspaceSearch organisationId={organisationId} projects={projects} project={project} canFilterReview={organisation.role !== "reader"}
      canFilterRole={organisation.role === "owner" || organisation.role === "editor"} action={searchOrganisation.bind(null, organisationId)} />
  </IdentityShell>
}
