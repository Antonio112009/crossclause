// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import { ArrowLeft } from "lucide-react"
import Link from "next/link"
import { notFound } from "next/navigation"
import { workspaceIdentity } from "@/app/_identity"
import { SignOutButton } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { readOrganisation, validUuid } from "@/server/organisations"
import { readProject } from "@/server/projects"
import { listProjectInvitations } from "@/server/project-invitations"
import { listProjectAccess } from "@/server/project-access"
import { accessEventCursor, accessEventLabels, listProjectAccessEvents } from "@/server/project-access-events"
import { ProjectInvitationForm, RemoveProjectAccessButton, RevokeInvitationButton } from "./invitation-form"

const utcDate = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })

export default async function ProjectPeoplePage({ params, searchParams }: {
  params: Promise<{ organisationId: string; projectId: string }>
  searchParams: Promise<{ before?: string | string[] }>
}) {
  const identity = await workspaceIdentity()
  if (!identity) return <IdentityUnavailable />
  const { organisationId, projectId } = await params
  if (!validUuid(organisationId) || !validUuid(projectId)) notFound()

  const scope = { organisationId, projectId, actorId: identity.actor.id }
  const pool = identity.runtime.applicationPool
  const context = await Promise.all([readProject(pool, scope, projectId), readOrganisation(pool, scope)]).catch(() => null)
  if (!context) return <IdentityUnavailable />
  const [project, organisation] = context
  if (!project || organisation?.role !== "owner") notFound()
  const before = accessEventCursor((await searchParams).before)
  const access = await Promise.all([
    listProjectAccess(pool, scope), listProjectInvitations(pool, scope), listProjectAccessEvents(pool, scope, before),
  ]).catch(() => null)
  if (!access) return <IdentityUnavailable />
  const [people, pending, history] = access
  const activityHref = `/workspace/${organisationId}/projects/${projectId}/people`

  return <IdentityShell wide actions={<SignOutButton />}>
    <Link href={`/workspace/${organisationId}/projects/${projectId}`} className="workspace-back">
      <ArrowLeft size={16} aria-hidden="true" /> {project.name}
    </Link>
    <header className="workspace-intro"><h1>Project access</h1></header>
    <section className="workspace-projects" aria-labelledby="project-colleagues">
      <h2 id="project-colleagues">Colleagues with access</h2>
      {people.length > 0 ? <ul className="organisation-list">
        {people.map(person => <li key={person.id} className="version-row">
          <div className="organisation-title">
            <strong>{person.name}</strong>
            <span>{person.email}</span>
            <span className="role-label">{person.role}</span>
          </div>
          <RemoveProjectAccessButton organisationId={organisationId} projectId={projectId} id={person.id}
            name={person.name} version={person.grantVersion} />
        </li>)}
      </ul> : <p className="projects-empty">Only organisation owners have access to this project.</p>}
    </section>
    <section className="identity-card project-invite-card">
      <h2>Invite a colleague</h2>
      <ProjectInvitationForm organisationId={organisationId} projectId={projectId} requestId={randomUUID()}
        pendingIds={pending.map(invitation => invitation.id)} />
    </section>
    <section className="workspace-projects" aria-labelledby="pending-invitations">
      <h2 id="pending-invitations">Pending invitations</h2>
      {pending.length > 0 ? <ul className="organisation-list">
        {pending.map(invitation => <li key={invitation.id} className="version-row">
          <div className="organisation-title">
            <strong>{invitation.email}</strong>
            <span className="role-label">{invitation.role}</span>
            <time dateTime={invitation.expiresAt.toISOString()}>Expires {utcDate.format(invitation.expiresAt)} UTC</time>
          </div>
          <RevokeInvitationButton organisationId={organisationId} projectId={projectId} id={invitation.id} />
        </li>)}
      </ul> : <p className="projects-empty">No pending invitations.</p>}
    </section>
    <section className="workspace-projects" id="access-activity" aria-labelledby="access-activity-title">
      <h2 id="access-activity-title">Access activity</h2>
      {history.events.length > 0 ? <ol className="organisation-list">
        {history.events.map(event => <li key={event.id} className="version-row access-event">
          <div className="organisation-title">
            <strong>{accessEventLabels[event.operation]}</strong>
            <span>{event.actor} · <time dateTime={event.at.toISOString()}>{utcDate.format(event.at)} UTC</time></span>
          </div>
          <details>
            <summary>Event details</summary>
            <dl className="organisation-title">
              <div><dt>Account ID</dt><dd>{event.actorId}</dd></div>
              <div><dt>Resource ID</dt><dd>{event.resourceId}</dd></div>
              <div><dt>Request reference</dt><dd>{event.request}</dd></div>
            </dl>
          </details>
        </li>)}
      </ol> : <p className="projects-empty">No access activity on this page.</p>}
      {before && <Link className="workspace-back" href={activityHref + "#access-activity"}>Latest activity</Link>}
      {history.earlier && <Link className="workspace-back" href={`${activityHref}?before=${history.earlier}#access-activity`}>Older activity</Link>}
    </section>
  </IdentityShell>
}
