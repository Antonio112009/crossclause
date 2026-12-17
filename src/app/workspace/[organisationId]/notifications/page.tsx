// SPDX-License-Identifier: AGPL-3.0-only
import { ArrowLeft } from "lucide-react"
import Link from "next/link"
import { notFound } from "next/navigation"
import { workspaceIdentity } from "@/app/_identity"
import { SignOutButton } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { readOrganisation, validUuid } from "@/server/organisations"
import { listReplyNotifications, recentNotificationLimit } from "@/server/reply-notifications"
import { saveReplyNotification } from "../actions"
import { NotificationForm } from "./notification-form"

const utcDate = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })

export default async function NotificationPage({ params }: { params: Promise<{ organisationId: string }> }) {
  const { organisationId } = await params
  if (!validUuid(organisationId)) notFound()
  const identity = await workspaceIdentity()
  if (!identity) return <IdentityUnavailable />
  const scope = { organisationId, actorId: identity.actor.id }
  const pool = identity.runtime.applicationPool
  const result = await Promise.all([readOrganisation(pool, scope), listReplyNotifications(pool, scope)]).catch(() => null)
  if (!result) return <IdentityUnavailable />
  const [organisation, inbox] = result
  if (!organisation) notFound()
  const workspace = `/workspace/${organisationId}`

  return <IdentityShell wide actions={<SignOutButton />}>
    <Link href={workspace} className="workspace-back"><ArrowLeft size={16} aria-hidden="true" /> {organisation.name}</Link>
    <header className="workspace-intro"><h1>Notifications</h1><p role="status">{inbox.unread} unread</p></header>
    <section className="workspace-projects" aria-labelledby="reply-notifications-title">
      <h2 id="reply-notifications-title">Discussion replies</h2>
      {inbox.more && <p className="projects-empty">Showing the latest {recentNotificationLimit} replies.</p>}
      {inbox.notifications.length > 0 ? <ol className="organisation-list">
        {inbox.notifications.map(({ projectId, contractId, noteId, activityId, contractTitle, author, at, read }) => {
          const key = { projectId, contractId, noteId, activityId }
          const discussion = `${workspace}/projects/${projectId}/contracts/${contractId}/notes#note-${noteId}`
          return <li key={`${projectId}/${contractId}/${noteId}/${activityId}`} className="version-row">
            <div className="organisation-title">
              <strong>{author} replied to your note</strong>
              <span>{contractTitle} · <time dateTime={at.toISOString()}>{utcDate.format(at)} UTC</time></span>
              {read || <span className="role-label">Unread</span>}
              <Link href={discussion}>Open discussion</Link>
            </div>
            <NotificationForm key={String(read)} read={read} action={saveReplyNotification.bind(null, organisationId, key, !read)} />
          </li>
        })}
      </ol> : <p className="projects-empty">No discussion replies.</p>}
    </section>
  </IdentityShell>
}
