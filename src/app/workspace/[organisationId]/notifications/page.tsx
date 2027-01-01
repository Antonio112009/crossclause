// SPDX-License-Identifier: AGPL-3.0-only
import Link from "next/link"
import { notFound } from "next/navigation"
import { getFormatter, getTranslations } from "next-intl/server"
import { workspaceIdentity } from "@/app/_identity"
import { buttonVariants } from "@/components/ui/button"
import { IdentityUnavailable } from "@/components/identity-shell"
import { WorkspaceShell } from "@/app/workspace/_shell"
import { RecheckOnRestore } from "@/components/recheck-on-restore"
import { documentConversationsEnabled } from "@/server/chat-enabled"
import { listOrganisations, readOrganisation, validUuid } from "@/server/organisations"
import { listWorkspaceNotifications, validWorkspaceNotificationPriority, validWorkspaceNotificationType,
  workspaceNotificationCursor, workspaceNotificationPriority } from "@/server/workspace-notifications"
import { listProjects } from "@/server/projects"
import { markAllNotificationsRead, saveNotification } from "../actions"
import { NotificationForm } from "./notification-form"

export default async function NotificationPage({ params, searchParams }: {
  params: Promise<{ organisationId: string }>
  searchParams: Promise<{ project?: string | string[]; view?: string | string[]; type?: string | string[]; priority?: string | string[]; before?: string | string[] }>
}) {
  const { organisationId } = await params
  const { project: requested, view, type: requestedType, priority: requestedPriority, before: requestedBefore } = await searchParams
  const before = workspaceNotificationCursor(requestedBefore)
  if (!validUuid(organisationId) || (requested && (typeof requested !== "string" || !validUuid(requested))) ||
    (view !== undefined && view !== "all" && view !== "unread") ||
    (requestedType && !validWorkspaceNotificationType(requestedType)) ||
    (requestedPriority && !validWorkspaceNotificationPriority(requestedPriority)) ||
    (requestedBefore !== undefined && !before)) notFound()
  const projectId = requested || undefined
  const type = validWorkspaceNotificationType(requestedType) ? requestedType : undefined
  const priority = validWorkspaceNotificationPriority(requestedPriority) ? requestedPriority : undefined
  const identity = await workspaceIdentity(organisationId)
  if (!identity) return <IdentityUnavailable />
  const scope = { organisationId, actorId: identity.actor.id }
  const pool = identity.runtime.applicationPool
  const result = await Promise.all([
    readOrganisation(pool, scope), listProjects(pool, scope), listProjects(pool, scope, true),
    listWorkspaceNotifications(pool, scope, { projectId, unreadOnly: view === "unread", type, priority, before: before ?? undefined }),
    listOrganisations(pool, scope.actorId, identity.factorConfirmed).catch(() => undefined),
  ]).catch(() => null)
  if (!result) return <IdentityUnavailable />
  const [organisation, active, archived, inbox, organisations] = result
  const projects = [...active, ...archived]
  if (!organisation || (projectId && !projects.some(project => project.id === projectId))) notFound()
  const workspace = `/workspace/${organisationId}`
  const [t, format] = await Promise.all([
    getTranslations("notificationInbox"), getFormatter(),
  ])
  const otherOrganisations = organisations?.filter(item => item.id !== organisation.id)
  function inboxHref(cursor?: string) {
    const filters = new URLSearchParams()
    if (projectId) filters.set("project", projectId)
    if (view === "all" || view === "unread") filters.set("view", view)
    if (type) filters.set("type", type)
    if (priority) filters.set("priority", priority)
    if (cursor) filters.set("before", cursor)
    const query = filters.toString()
    return `${workspace}/notifications${query ? "?" + query : ""}`
  }

  return <RecheckOnRestore><WorkspaceShell organisationId={organisationId}>
    <header className="workspace-intro project-heading">
      <div><h1>{t("title")}</h1><p role="status">{t("unreadCount", { count: inbox.unread })}</p></div>
      {!!otherOrganisations?.length && <details>
        <summary>{t("switchOrganisation")}</summary>
        <nav aria-label={t("switchOrganisation")}>
          <ul className="template-list">
            {otherOrganisations.map(item => <li key={item.id}>
              <Link href={`/workspace/${item.id}/notifications`} prefetch={false}>{item.name}</Link>
            </li>)}
          </ul>
        </nav>
      </details>}
      {organisations === undefined && <p role="status">{t("organisationsUnavailable")}</p>}
    </header>
    <section className="workspace-projects" aria-labelledby="notification-activity-title">
      <h2 id="notification-activity-title">{t("activity")}</h2>
      <div className="flex flex-wrap items-end gap-3">
        <form method="get" className="flex flex-wrap items-end gap-3" aria-label={t("filterActivity")}>
          <div className="identity-input">
            <label htmlFor="notification-project">{t("project")}</label>
            <select id="notification-project" name="project" defaultValue={projectId ?? ""}>
              <option value="">{t("allProjects")}</option>
              {projects.map(project => <option key={project.id} value={project.id}>{project.name}</option>)}
            </select>
          </div>
          <div className="identity-input">
            <label htmlFor="notification-status">{t("status")}</label>
            <select id="notification-status" name="view" defaultValue={view ?? "all"}>
              <option value="all">{t("allNotifications")}</option>
              <option value="unread">{t("unreadNotifications")}</option>
            </select>
          </div>
          <div className="identity-input">
            <label htmlFor="notification-priority">{t("priority")}</label>
            <select id="notification-priority" name="priority" defaultValue={priority ?? ""}>
              <option value="">{t("allPriorities")}</option>
              <option value="attention">{t("attention")}</option>
              <option value="routine">{t("routine")}</option>
            </select>
          </div>
          <div className="identity-input">
            <label htmlFor="notification-type">{t("type")}</label>
            <select id="notification-type" name="type" defaultValue={type ?? ""}>
              <option value="">{t("allTypes")}</option>
              <option value="reply">{t("replies")}</option>
              <option value="mention">{t("mentions")}</option>
              <option value="assignment">{t("assignments")}</option>
              <option value="finding-assignment">{t("findingAssignments")}</option>
              <option value="review-request">{t("reviewRequests")}</option>
              <option value="check-completed">{t("completedChecks")}</option>
              <option value="colleague-edit">{t("colleagueEdits")}</option>
              <option value="check-action-required">{t("checksRequiringAction")}</option>
              <option value="check-failed">{t("failedChecks")}</option>
              {documentConversationsEnabled() && (organisation.role === "owner" || organisation.role === "editor") && <>
                <option value="agent-decision">{t("agentDecisions")}</option>
                <option value="agent-stopped">{t("agentStopped")}</option>
                <option value="agent-completed">{t("agentCompleted")}</option>
                <option value="schedule-approval">{t("scheduleApprovals")}</option>
                <option value="schedule-blocked">{t("scheduleBlocked")}</option>
                <option value="playbook-risk">{t("playbookRisks")}</option>
              </>}
            </select>
          </div>
          <button type="submit" className={buttonVariants({ variant: "outline" })}>{t("submitFilter")}</button>
        </form>
        {inbox.unread > 0 && <NotificationForm label={t("markAllRead")} pendingLabel={t("saving")}
          action={markAllNotificationsRead.bind(null, organisationId, projectId, type, priority)} />}
      </div>
      {inbox.notifications.length > 0 ? <ol className="organisation-list">
        {inbox.notifications.map(({ projectId, contractId, subjectId, eventId, source, contractTitle, projectTitle, author, at, read, type, editGroup, actionCount, findingReference, schedule, playbook }) => {
          const key = { projectId, contractId, subjectId, eventId, source }
          const contract = `${workspace}/projects/${projectId}/contracts/${contractId}`
          const check = source === "check"
          const review = type === "review-request"
          const agent = source === "agent"
          const destination = agent ? `${workspace}/tasks?job=${eventId}`
            : schedule ? `${workspace}/tasks?schedule=${subjectId}`
            : playbook ? `${workspace}/playbooks?book=${subjectId}&project=${projectId}&agreement=${contractId}`
            : editGroup ? `${contract}?revision=${editGroup.revision}`
            : findingReference ? `${contract}/checks?${new URLSearchParams({
              snapshot: subjectId, rules: String(findingReference.rules),
            })}#${encodeURIComponent("finding-" + findingReference.finding)}`
            : review ? `${contract}/versions#snapshot-${subjectId}`
            : check ? `${contract}/checks?snapshot=${subjectId}#check-run-${eventId}` : `${contract}/notes#note-${subjectId}`
          const message = t(`event.${type}`, {
            author: author ?? "", count: editGroup?.count ?? actionCount ?? playbook?.count ?? 1,
            revision: schedule?.revision ?? playbook?.revision ?? "",
          })
          const openLabel = t(agent ? "openAgentTask" : schedule ? "openSchedule" : playbook ? "openPlaybook" :
            editGroup ? "openRevision" : findingReference ? "openFinding" :
            review ? "openReview" : check ? "openCheck" : "openDiscussion")
          const needsAttention = workspaceNotificationPriority(type) === "attention"
          return <li key={`${source}/${projectId}/${contractId}/${subjectId}/${eventId}`} className="version-row">
            <div className="organisation-title">
              <strong>{message}</strong>
              <span>{projectTitle} · {contractTitle} · <time dateTime={at.toISOString()}>{format.dateTime(at, { dateStyle: "medium", timeStyle: "short" })} UTC</time></span>
              {needsAttention && <span className="font-semibold">{t("attention")}</span>}
              {schedule && <span>{t(`scheduleReason.${schedule.reason}`)}</span>}
              {actionCount && <span>{t("reviewCheckIssues")}</span>}
              {read || <span className="role-label">{t("unread")}</span>}
              <Link href={destination} prefetch={agent || schedule || playbook ? false : null}>{openLabel}</Link>
            </div>
            <NotificationForm key={String(read)} label={t(read ? "markUnread" : "markRead")} pendingLabel={t("saving")}
              action={saveNotification.bind(null, organisationId, key, !read, editGroup?.revision)} />
          </li>
        })}
      </ol> : <p className="projects-empty">{t(before ? "pageEmpty" : view === "unread" ? "emptyUnread" : "empty")}</p>}
      {(before || inbox.next) && <nav className="revision-navigation" aria-label={t("pages")}>
        {before && <Link href={inboxHref()} prefetch={false}>{t("newest")}</Link>}
        {inbox.next && <Link href={inboxHref(inbox.next)} prefetch={false}>{t("older")}</Link>}
      </nav>}
    </section>
  </WorkspaceShell></RecheckOnRestore>
}
