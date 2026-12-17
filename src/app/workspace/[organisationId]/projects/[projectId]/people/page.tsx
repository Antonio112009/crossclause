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
import { ProjectInvitationForm, RevokeInvitationButton } from "./invitation-form"

const utcDate = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })

export default async function ProjectPeoplePage({ params }: { params: Promise<{ organisationId: string; projectId: string }> }) {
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
  const pending = await listProjectInvitations(pool, scope).catch(() => null)
  if (!pending) return <IdentityUnavailable />

  return <IdentityShell wide actions={<SignOutButton />}>
    <Link href={`/workspace/${organisationId}/projects/${projectId}`} className="workspace-back">
      <ArrowLeft size={16} aria-hidden="true" /> {project.name}
    </Link>
    <header className="workspace-intro"><h1>Project invitations</h1></header>
    <section className="identity-card">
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
  </IdentityShell>
}
