// SPDX-License-Identifier: AGPL-3.0-only
import { ArrowLeft } from "lucide-react"
import Link from "next/link"
import { notFound } from "next/navigation"
import { workspaceIdentity } from "@/app/_identity"
import { buttonVariants } from "@/components/ui/button"
import { SignOutButton } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { readOrganisation, validUuid } from "@/server/organisations"
import { listReplyNotifications, recentNotificationLimit } from "@/server/reply-notifications"
import { listProjects } from "@/server/projects"
import { markAllRepliesRead, saveReplyNotification } from "../actions"
import { NotificationForm } from "./notification-form"

const utcDate = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })

export default async function NotificationPage({ params, searchParams }: {
  params: Promise<{ organisationId: string }>
  searchParams: Promise<{ project?: string | string[]; view?: string | string[] }>
}) {
  const { organisationId } = await params
  const { project: requested, view } = await searchParams
  if (!validUuid(organisationId) || (requested && (typeof requested !== "string" || !validUuid(requested))) ||
    (view !== undefined && view !== "all" && view !== "unread")) notFound()
  const projectId = requested || undefined
  const identity = await workspaceIdentity()
  if (!identity) return <IdentityUnavailable />
  const scope = { organisationId, actorId: identity.actor.id }
  const pool = identity.runtime.applicationPool
  const result = await Promise.all([
    readOrganisation(pool, scope), listProjects(pool, scope), listProjects(pool, scope, true),
    listReplyNotifications(pool, scope, { projectId, unreadOnly: view === "unread" }),
  ]).catch(() => null)
  if (!result) return <IdentityUnavailable />
  const [organisation, active, archived, inbox] = result
  const projects = [...active, ...archived]
  if (!organisation || (projectId && !projects.some(project => project.id === projectId))) notFound()
  const workspace = `/workspace/${organisationId}`

  return <IdentityShell wide actions={<SignOutButton />}>
    <Link href={workspace} className="workspace-back"><ArrowLeft size={16} aria-hidden="true" /> {organisation.name}</Link>
    <header className="workspace-intro"><h1>Notifications</h1><p role="status">{inbox.unread} unread</p></header>
    <section className="workspace-projects" aria-labelledby="reply-notifications-title">
      <h2 id="reply-notifications-title">Discussion replies</h2>
      <div className="flex flex-wrap items-end gap-3">
        <form method="get" className="flex flex-wrap items-end gap-3" aria-label="Filter discussion replies">
          <div className="identity-input">
            <label htmlFor="notification-project">Project</label>
            <select id="notification-project" name="project" defaultValue={projectId ?? ""}>
              <option value="">All visible projects</option>
              {projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
            </select>
          </div>
          <div className="identity-input">
            <label htmlFor="notification-status">Status</label>
            <select id="notification-status" name="view" defaultValue={view ?? "all"}>
              <option value="all">All replies</option>
              <option value="unread">Unread replies</option>
            </select>
          </div>
          <button type="submit" className={buttonVariants({ variant: "outline" })}>Filter replies</button>
        </form>
        {inbox.unread > 0 && <NotificationForm label="Mark all read" action={markAllRepliesRead.bind(null, organisationId, projectId)} />}
      </div>
      {inbox.more && <p className="projects-empty">Showing the latest {recentNotificationLimit} replies.</p>}
      {inbox.notifications.length > 0 ? <ol className="organisation-list">
        {inbox.notifications.map(({ projectId, contractId, noteId, activityId, contractTitle, projectTitle, author, at, read }) => {
          const key = { projectId, contractId, noteId, activityId }
          const discussion = `${workspace}/projects/${projectId}/contracts/${contractId}/notes#note-${noteId}`
          return <li key={`${projectId}/${contractId}/${noteId}/${activityId}`} className="version-row">
            <div className="organisation-title">
              <strong>{author} replied to your note</strong>
              <span>{projectTitle} · {contractTitle} · <time dateTime={at.toISOString()}>{utcDate.format(at)} UTC</time></span>
              {read || <span className="role-label">Unread</span>}
              <Link href={discussion}>Open discussion</Link>
            </div>
            <NotificationForm key={String(read)} label={read ? "Mark unread" : "Mark read"} action={saveReplyNotification.bind(null, organisationId, key, !read)} />
          </li>
        })}
      </ol> : <p className="projects-empty">{view === "unread" ? "No unread discussion replies." : "No discussion replies."}</p>}
    </section>
  </IdentityShell>
}
