// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import { ArrowLeft } from "lucide-react"
import Link from "next/link"
import { notFound } from "next/navigation"
import { NextIntlClientProvider } from "next-intl"
import { getFormatter, getMessages, getTranslations } from "next-intl/server"
import { workspaceIdentity } from "@/app/_identity"
import { SignOutButton } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { readOrganisation, validUuid } from "@/server/organisations"
import { readProject } from "@/server/projects"
import { listProjectInvitations } from "@/server/project-invitations"
import { listProjectAccess } from "@/server/project-access"
import { listProjectAccessEvents, projectEventCursor } from "@/server/project-access-events"
import { listDocumentExportEvents } from "@/server/document-export-events"
import { ProjectInvitationForm, RemoveProjectAccessButton, RevokeInvitationButton } from "./invitation-form"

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
  const [t, roles, format, { projectPeople }] = await Promise.all([
    getTranslations("projectPeople"), getTranslations("home.roles"), getFormatter(), getMessages(),
  ])
  const savedTime = (at: Date) => t("utcTime", { time: format.dateTime(at, { dateStyle: "medium", timeStyle: "short" }) })
  const projectHref = `/workspace/${organisationId}/projects/${projectId}`
  const activityHref = projectHref + "/people"

  return <IdentityShell wide actions={<SignOutButton />}><NextIntlClientProvider messages={{ projectPeople }}>
    <Link href={projectHref} className="workspace-back">
      <ArrowLeft size={16} aria-hidden="true" /> {project.name}
    </Link>
    <header className="workspace-intro"><h1>{t("title")}</h1></header>
    <section className="workspace-projects" aria-labelledby="project-colleagues">
      <h2 id="project-colleagues">{t("colleagues")}</h2>
      {people.length > 0 ? <ul className="organisation-list">
        {people.map(person => <li key={person.id} className="version-row">
          <div className="organisation-title">
            <strong>{person.name}</strong>
            <span>{person.email}</span>
            <span className="role-label">{roles(person.role)}</span>
          </div>
          <RemoveProjectAccessButton organisationId={organisationId} projectId={projectId} id={person.id}
            name={person.name} version={person.grantVersion} />
        </li>)}
      </ul> : <p className="projects-empty">{t("ownersOnly")}</p>}
    </section>
    <section className="identity-card project-invite-card">
      <h2>{t("invite")}</h2>
      <ProjectInvitationForm organisationId={organisationId} projectId={projectId} requestId={randomUUID()}
        pendingIds={pending.map(invitation => invitation.id)} />
    </section>
    <section className="workspace-projects" aria-labelledby="pending-invitations">
      <h2 id="pending-invitations">{t("pending")}</h2>
      {pending.length > 0 ? <ul className="organisation-list">
        {pending.map(invitation => <li key={invitation.id} className="version-row">
          <div className="organisation-title">
            <strong>{invitation.email}</strong>
            <span className="role-label">{roles(invitation.role)}</span>
            <time dateTime={invitation.expiresAt.toISOString()}>{t("expires", { time: savedTime(invitation.expiresAt) })}</time>
          </div>
          <RevokeInvitationButton organisationId={organisationId} projectId={projectId} id={invitation.id} />
        </li>)}
      </ul> : <p className="projects-empty">{t("noPending")}</p>}
    </section>
    <section className="workspace-projects" id="access-activity" aria-labelledby="access-activity-title">
      <h2 id="access-activity-title">{t("activity")}</h2>
      {history.events.length > 0 ? <ol className="organisation-list">
        {history.events.map(event => <li key={event.id} className="version-row access-event">
          <div className="organisation-title">
            <strong>{t(`events.${event.operation}`)}</strong>
            <span>{event.actor} · <time dateTime={event.at.toISOString()}>{savedTime(event.at)}</time></span>
          </div>
          <details>
            <summary>{t("eventDetails")}</summary>
            <dl className="organisation-title">
              <div><dt>{t("accountId")}</dt><dd>{event.actorId}</dd></div>
              <div><dt>{t("resourceId")}</dt><dd>{event.resourceId}</dd></div>
              <div><dt>{t("requestReference")}</dt><dd>{event.request}</dd></div>
            </dl>
          </details>
        </li>)}
      </ol> : <p className="projects-empty">{t("noActivity")}</p>}
      {before && <Link className="workspace-back" href={activityHref + "#access-activity"}>{t("latestActivity")}</Link>}
      {history.earlier && <Link className="workspace-back" href={`${activityHref}?before=${history.earlier}#access-activity`}>{t("olderActivity")}</Link>}
    </section>
    <section className="workspace-projects" id="word-exports" aria-labelledby="word-exports-title">
      <h2 id="word-exports-title">{t("exports")}</h2>
      {exports.events.length > 0 ? <ol className="organisation-list">
        {exports.events.map(event => <li key={event.id} className="version-row access-event">
          <div className="organisation-title">
            <strong>{t(event.snapshotId ? `exportFormats.${event.format}` : "exportFormats.preview")}</strong>
            <span>{event.actor} · <time dateTime={event.at.toISOString()}>{savedTime(event.at)}</time></span>
            <Link href={`${projectHref}/contracts/${event.contractId}?revision=${event.revision}`}>{t("revision", { revision: event.revision })}</Link>
          </div>
          <details>
            <summary>{t("eventDetails")}</summary>
            <dl className="organisation-title">
              <div><dt>{t("accountId")}</dt><dd>{event.actorId}</dd></div>
              <div><dt>{t("contractId")}</dt><dd>{event.contractId}</dd></div>
              {event.snapshotId && <div><dt>{t("snapshotId")}</dt><dd>{event.snapshotId}</dd></div>}
              <div><dt>{t("requestId")}</dt><dd>{event.requestId}</dd></div>
            </dl>
          </details>
        </li>)}
      </ol> : <p className="projects-empty">{t("noExports")}</p>}
      {exportsBefore && <Link className="workspace-back" href={activityHref + "#word-exports"}>{t("latestExports")}</Link>}
      {exports.earlier && <Link className="workspace-back" href={`${activityHref}?exportsBefore=${exports.earlier}#word-exports`}>{t("olderExports")}</Link>}
    </section>
  </NextIntlClientProvider></IdentityShell>
}
