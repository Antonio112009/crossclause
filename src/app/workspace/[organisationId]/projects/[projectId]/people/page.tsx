// SPDX-License-Identifier: AGPL-3.0-only
import { Users as PageIcon } from "lucide-react"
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
import { accessEventLabels, listProjectAccessEvents, projectEventCursor } from "@/server/project-access-events"
import { listDocumentExportEvents } from "@/server/document-export-events"
import { ProjectInvitationForm, RemoveProjectAccessButton, RevokeInvitationButton } from "./invitation-form"

const snapshotExportLabels = {
  word: "Word copy prepared",
  pdf: "PDF copy prepared",
  "integrity-report": "Markdown integrity report prepared",
}
const utcDate = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })

export default async function ProjectPeoplePage({ params, searchParams }: {
  params: Promise<{ organisationId: string; projectId: string }>
  searchParams: Promise<{ before?: string | string[]; exportsBefore?: string | string[] }>
}) {
  const { organisationId, projectId } = await params
  const identity = await workspaceIdentity(organisationId)
  if (!identity) return <IdentityUnavailable />
  if (!validUuid(organisationId) || !validUuid(projectId)) notFound()

  const scope = { organisationId, projectId, actorId: identity.actor.id }
  const pool = identity.runtime.applicationPool
  const context = await Promise.all([readProject(pool, scope, projectId), readOrganisation(pool, scope)]).catch(() => null)
  if (!context) return <IdentityUnavailable />
  const [project, organisation] = context
  if (!project || organisation?.role !== "owner") notFound()
  const search = await searchParams
  const before = projectEventCursor(search.before)
  const exportsBefore = projectEventCursor(search.exportsBefore)
  const access = await Promise.all([
    listProjectAccess(pool, scope), listProjectInvitations(pool, scope),
    listProjectAccessEvents(pool, scope, before), listDocumentExportEvents(pool, scope, exportsBefore),
  ]).catch(() => null)
  if (!access) return <IdentityUnavailable />
  const [people, pending, history, exports] = access
  const projectHref = `/workspace/${organisationId}/projects/${projectId}`
  const activityHref = projectHref + "/people"

  return <IdentityShell wide actions={<SignOutButton />}>
    <Link href={projectHref} className="workspace-back">
      <ArrowLeft size={16} aria-hidden="true" /> {project.name}
    </Link>
    <header className="workspace-intro"><h1><PageIcon aria-hidden="true" className="page-icon" />Project access</h1></header>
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
    <section className="workspace-projects" id="word-exports" aria-labelledby="word-exports-title">
      <h2 id="word-exports-title">Document export history</h2>
      {exports.events.length > 0 ? <ol className="organisation-list">
        {exports.events.map(event => <li key={event.id} className="version-row access-event">
          <div className="organisation-title">
            <strong>{event.snapshotId ? snapshotExportLabels[event.format] : "PDF preview prepared"}</strong>
            <span>{event.actor} · <time dateTime={event.at.toISOString()}>{utcDate.format(event.at)} UTC</time></span>
            <Link href={`${projectHref}/contracts/${event.contractId}?revision=${event.revision}`}>Revision {event.revision}</Link>
          </div>
          <details>
            <summary>Event details</summary>
            <dl className="organisation-title">
              <div><dt>Account ID</dt><dd>{event.actorId}</dd></div>
              <div><dt>Contract ID</dt><dd>{event.contractId}</dd></div>
              {event.snapshotId && <div><dt>Snapshot ID</dt><dd>{event.snapshotId}</dd></div>}
              <div><dt>Request ID</dt><dd>{event.requestId}</dd></div>
            </dl>
          </details>
        </li>)}
      </ol> : <p className="projects-empty">No document exports on this page.</p>}
      {exportsBefore && <Link className="workspace-back" href={activityHref + "#word-exports"}>Latest exports</Link>}
      {exports.earlier && <Link className="workspace-back" href={`${activityHref}?exportsBefore=${exports.earlier}#word-exports`}>Older exports</Link>}
    </section>
  </IdentityShell>
}
