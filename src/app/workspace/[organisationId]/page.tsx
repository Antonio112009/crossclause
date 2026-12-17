// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft, ArrowRight, Folder } from "lucide-react"
import { SignOutButton } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { NameForm } from "@/components/name-form"
import { buttonVariants } from "@/components/ui/button"
import { workspaceIdentity } from "@/app/_identity"
import { readOrganisation, validUuid } from "@/server/organisations"
import { listProjects, projectNameLimit } from "@/server/projects"
import { readOrganisationIsolation } from "@/server/organisation-isolation"
import { recentOrganisationActivity } from "@/server/organisation-activity"
import { addProject, saveOrganisationIsolation } from "./actions"
import { IsolationForm } from "./isolation-form"
import { RecentActivity } from "./recent-activity"

function ProjectLinks({ organisationId, projects }: { organisationId: string; projects: { id: string; name: string }[] }) {
  return <ul className="organisation-list">
    {projects.map(project => <li key={project.id}>
      <Link href={`/workspace/${organisationId}/projects/${project.id}`} className="organisation-link">
        <span className="file-icon" aria-hidden="true"><Folder size={20} /></span>
        <span className="organisation-title"><strong>{project.name}</strong></span>
        <ArrowRight size={18} aria-hidden="true" />
      </Link>
    </li>)}
  </ul>
}

export default async function OrganisationPage({ params }: { params: Promise<{ organisationId: string }> }) {
  const identity = await workspaceIdentity()
  if (!identity) return <IdentityUnavailable />
  const { organisationId } = await params
  if (!validUuid(organisationId)) notFound()

  const pool = identity.runtime.applicationPool
  const scope = { actorId: identity.actor.id, organisationId }
  const organisation = await readOrganisation(pool, scope).catch(() => undefined)
  if (organisation === undefined) return <IdentityUnavailable />
  if (!organisation) notFound()
  const content = await Promise.all([
    listProjects(pool, scope),
    listProjects(pool, scope, true),
    organisation.role === "owner" ? readOrganisationIsolation(pool, scope) : null,
    recentOrganisationActivity(pool, scope).catch(() => null),
  ]).catch(() => null)
  if (!content) return <IdentityUnavailable />
  const [projects, archivedProjects, isolation, activity] = content

  return <IdentityShell wide actions={<SignOutButton />}>
    <Link href="/workspace" className="workspace-back"><ArrowLeft size={16} aria-hidden="true" /> Organisations</Link>
    <header className="workspace-intro project-heading">
      <h1>{organisation.name}</h1>
      <div className="project-heading-actions">
        <Link className={buttonVariants({ variant: "outline" })} href={`/workspace/${organisationId}/search`}>Search organisation</Link>
        {(organisation.role === "owner" || organisation.role === "reviewer") && <Link className={buttonVariants({ variant: "outline" })}
          href={`/workspace/${organisationId}/reviews`}>Contracts awaiting my review</Link>}
        {(organisation.role === "owner" || organisation.role === "editor") && <Link className={buttonVariants({ variant: "outline" })}
          href={`/workspace/${organisationId}/questions`}>Open drafting questions</Link>}
        <Link className={buttonVariants({ variant: "outline" })} href={`/workspace/${organisationId}/notifications`}>Notifications</Link>
        {organisation.role === "owner" && <Link className={buttonVariants({ variant: "outline" })}
          href={`/workspace/${organisationId}/profile`}>Company profile</Link>}
        {organisation.role === "owner" && <Link className={buttonVariants({ variant: "outline" })}
          href={"/workspace/" + organisationId + "/clients"}>Client directory</Link>}
        {organisation.role === "owner" && <Link className={buttonVariants({ variant: "outline" })}
          href={"/workspace/" + organisationId + "/letterheads"}>Letterheads</Link>}
      </div>
    </header>
    <dl className="organisation-facts">
      <div><dt>Your role</dt><dd className="role-label">{organisation.role}</dd></div>
      <div><dt>Isolation</dt><dd>{(isolation?.isolated ?? organisation.isolated) ? "On" : "Off"}</dd></div>
    </dl>
    {isolation && <IsolationForm key={isolation.version} isolated={isolation.isolated}
      action={saveOrganisationIsolation.bind(null, organisationId, isolation.version)} />}
    <section className="workspace-projects" aria-labelledby="projects-title">
      <h2 id="projects-title">Projects</h2>
      {organisation.role === "owner" && <NameForm action={addProject.bind(null, organisationId, randomUUID())}
        label="Project name" createLabel="Create project" nameLimit={projectNameLimit} />}
      {projects.length ? <ProjectLinks organisationId={organisationId} projects={projects} />
        : <p className="projects-empty">No active projects.</p>}
    </section>
    {archivedProjects.length > 0 && <details className="workspace-projects">
      <summary>Archived projects</summary>
      <ProjectLinks organisationId={organisationId} projects={archivedProjects} />
    </details>}
    <RecentActivity organisationId={organisationId} activity={activity} />
  </IdentityShell>
}
