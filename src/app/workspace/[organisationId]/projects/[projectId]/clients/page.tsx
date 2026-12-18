// SPDX-License-Identifier: AGPL-3.0-only
import { ArrowLeft } from "lucide-react"
import Link from "next/link"
import { notFound } from "next/navigation"
import { workspaceIdentity } from "@/app/_identity"
import { SignOutButton } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { listOrganisationClients, listProjectClients } from "@/server/clients"
import { readOrganisation, validUuid } from "@/server/organisations"
import { readProject } from "@/server/projects"
import { addClientLink } from "../../../actions"
import { LinkClientForm } from "./link-client-form"

export default async function ProjectClientsPage({ params }: {
  params: Promise<{ organisationId: string; projectId: string }>
}) {
  const { organisationId, projectId } = await params
  const identity = await workspaceIdentity(organisationId)
  if (!identity) return <IdentityUnavailable />
  if (![organisationId, projectId].every(validUuid)) notFound()

  const pool = identity.runtime.applicationPool
  const scope = { organisationId, projectId, actorId: identity.actor.id }
  const parent = await Promise.all([readProject(pool, scope, projectId), readOrganisation(pool, scope)]).catch(() => undefined)
  if (!parent) return <IdentityUnavailable />
  const [project, organisation] = parent
  if (!project || !organisation) notFound()
  const canLink = organisation.role === "owner" && !project.archivedAt
  const rows = await Promise.all([
    listProjectClients(pool, scope),
    canLink ? listOrganisationClients(pool, scope) : [],
  ]).catch(() => undefined)
  if (!rows) return <IdentityUnavailable />
  const [linked, directory] = rows
  const linkedIds = new Set(linked.map(client => client.id))
  const candidates = directory.filter(client => !linkedIds.has(client.id))
  const organisationHref = "/workspace/" + organisationId
  const projectHref = organisationHref + "/projects/" + projectId
  const directoryHref = organisationHref + "/clients"

  return <IdentityShell wide actions={<SignOutButton />}>
    <Link href={projectHref} className="workspace-back">
      <ArrowLeft size={16} aria-hidden="true" /> {project.name}
    </Link>
    <header className="workspace-intro"><h1>Project clients</h1><p>{organisation.name} · {project.name}</p></header>
    <section className="workspace-projects" aria-labelledby="project-clients-title">
      <h2 id="project-clients-title">Linked clients</h2>
      {linked.length ? <ul className="organisation-list">
        {linked.map(({ id, name }) => <li key={id} id={"client-" + id} className="version-row">
          <div className="organisation-title"><strong>{name}</strong>
            {organisation.role === "owner" && <Link href={directoryHref + "#client-" + id}>Open client record</Link>}
          </div>
        </li>)}
      </ul> : <p className="projects-empty">No clients linked to this project.</p>}
    </section>
    {canLink && <section className="workspace-projects" aria-labelledby="link-client-title">
      <h2 id="link-client-title">Link a client</h2>
      {candidates.length ? <LinkClientForm options={candidates} action={addClientLink.bind(null, organisationId, projectId)} />
        : <Link className="workspace-back" href={directoryHref}>Open client directory</Link>}
    </section>}
  </IdentityShell>
}
