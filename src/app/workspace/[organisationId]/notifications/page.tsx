// SPDX-License-Identifier: AGPL-3.0-only
import { ArrowLeft } from "lucide-react"
import Link from "next/link"
import { notFound } from "next/navigation"
import { workspaceIdentity } from "@/app/_identity"
import { buttonVariants } from "@/components/ui/button"
import { SignOutButton } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { readOrganisation, validUuid } from "@/server/organisations"
import { recentNotificationLimit } from "@/server/reply-notifications"
import { listWorkspaceNotifications, validWorkspaceNotificationType } from "@/server/workspace-notifications"
import { listProjects } from "@/server/projects"
import { markAllNotificationsRead, saveNotification } from "../actions"
import { NotificationForm } from "./notification-form"

const notificationMessages = {
  reply: "replied to your note",
  mention: "mentioned you in a reply",
  assignment: "assigned a discussion to you",
}

const utcDate = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })

export default async function NotificationPage({ params, searchParams }: {
  params: Promise<{ organisationId: string }>
  searchParams: Promise<{ project?: string | string[]; view?: string | string[]; type?: string | string[] }>
}) {
  const { organisationId } = await params
  const { project: requested, view, type: requestedType } = await searchParams
  if (!validUuid(organisationId) || (requested && (typeof requested !== "string" || !validUuid(requested))) ||
    (view !== undefined && view !== "all" && view !== "unread") ||
    (requestedType && !validWorkspaceNotificationType(requestedType))) notFound()
  const projectId = requested || undefined
  const type = validWorkspaceNotificationType(requestedType) ? requestedType : undefined
  const identity = await workspaceIdentity(organisationId)
  if (!identity) return <IdentityUnavailable />
  const scope = { organisationId, actorId: identity.actor.id }
  const pool = identity.runtime.applicationPool
  const result = await Promise.all([
    readOrganisation(pool, scope), listProjects(pool, scope), listProjects(pool, scope, true),
    listWorkspaceNotifications(pool, scope, { projectId, unreadOnly: view === "unread", type }),
  ]).catch(() => null)
  if (!result) return <IdentityUnavailable />
  const [organisation, active, archived, inbox] = result
  const projects = [...active, ...archived]
  if (!organisation || (projectId && !projects.some(project => project.id === projectId))) notFound()
  const workspace = `/workspace/${organisationId}`

  return <IdentityShell wide actions={<SignOutButton />}>
    <Link href={workspace} className="workspace-back"><ArrowLeft size={16} aria-hidden="true" /> {organisation.name}</Link>
    <header className="workspace-intro"><h1>Notifications</h1><p role="status">{inbox.unread} unread</p></header>
    <section className="workspace-projects" aria-labelledby="notification-activity-title">
      <h2 id="notification-activity-title">Workspace activity</h2>
      <div className="flex flex-wrap items-end gap-3">
        <form method="get" className="flex flex-wrap items-end gap-3" aria-label="Filter workspace activity">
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
              <option value="all">All notifications</option>
              <option value="unread">Unread notifications</option>
            </select>
          </div>
          <div className="identity-input">
            <label htmlFor="notification-type">Type</label>
            <select id="notification-type" name="type" defaultValue={type ?? ""}>
              <option value="">All types</option>
              <option value="reply">Replies</option>
              <option value="mention">Mentions</option>
              <option value="assignment">Assignments</option>
              <option value="review-request">Review requests</option>
              <option value="check-completed">Completed checks</option>
              <option value="check-failed">Failed checks</option>
            </select>
          </div>
          <button type="submit" className={buttonVariants({ variant: "outline" })}>Filter notifications</button>
        </form>
        {inbox.unread > 0 && <NotificationForm label="Mark all read" action={markAllNotificationsRead.bind(null, organisationId, projectId, type)} />}
      </div>
      {inbox.more && <p className="projects-empty">Showing the latest {recentNotificationLimit} notifications.</p>}
      {inbox.notifications.length > 0 ? <ol className="organisation-list">
        {inbox.notifications.map(({ projectId, contractId, subjectId, eventId, source, contractTitle, projectTitle, author, at, read, type }) => {
          const key = { projectId, contractId, subjectId, eventId, source }
          const contract = `${workspace}/projects/${projectId}/contracts/${contractId}`
          const check = type === "check-completed" || type === "check-failed"
          const review = type === "review-request"
          const destination = review ? `${contract}/versions#snapshot-${subjectId}`
            : check ? `${contract}/checks?snapshot=${subjectId}#check-run-${eventId}` : `${contract}/notes#note-${subjectId}`
          const message = review ? `${author} requested a snapshot review`
            : check ? type === "check-completed" ? "Saved check completed" : "Saved check failed"
            : `${author} ${notificationMessages[type]}`
          const openLabel = review ? "Open review request" : check ? "Open check run" : "Open discussion"
          return <li key={`${source}/${projectId}/${contractId}/${subjectId}/${eventId}`} className="version-row">
            <div className="organisation-title">
              <strong>{message}</strong>
              <span>{projectTitle} · {contractTitle} · <time dateTime={at.toISOString()}>{utcDate.format(at)} UTC</time></span>
              {read || <span className="role-label">Unread</span>}
              <Link href={destination}>{openLabel}</Link>
            </div>
            <NotificationForm key={String(read)} label={read ? "Mark unread" : "Mark read"}
              action={saveNotification.bind(null, organisationId, key, !read)} />
          </li>
        })}
      </ol> : <p className="projects-empty">{view === "unread" ? "No unread notifications." : "No notifications."}</p>}
    </section>
  </IdentityShell>
}
