// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import Link from "next/link"
import { notFound } from "next/navigation"
import { NextIntlClientProvider } from "next-intl"
import { getFormatter, getMessages, getTranslations } from "next-intl/server"
import { ArrowLeft } from "lucide-react"
import { workspaceIdentity } from "@/app/_identity"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { SignOutButton } from "@/components/identity-forms"
import { NameForm } from "@/components/name-form"
import { validUuid } from "@/server/organisations"
import { projectNameLimit, readProjectInventory, readProjectSettings } from "@/server/projects"
import { holdReasonLimit, listProjectHolds } from "@/server/project-holds"
import { readProjectRetention } from "@/server/project-retention"
import { savePreservationHold, saveProjectArchive, saveProjectName } from "../actions"
import { ProjectArchiveForm } from "./archive-form"
import { ProjectHoldForm } from "./hold-form"
import { ProjectRetentionForm } from "./retention-form"
import { saveRetentionPeriods } from "./retention-actions"

const utcDate = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })

export default async function ProjectSettingsPage({ params }: { params: Promise<{ organisationId: string; projectId: string }> }) {
  const { organisationId, projectId } = await params
  const identity = await workspaceIdentity(organisationId)
  if (!identity) return <IdentityUnavailable />
  if (!validUuid(organisationId) || !validUuid(projectId)) notFound()
  const scope = { organisationId, projectId, actorId: identity.actor.id }
  const pool = identity.runtime.applicationPool
  const settings = await readProjectSettings(pool, scope).catch(() => undefined)
  if (settings === undefined) return <IdentityUnavailable />
  if (!settings) notFound()
  const [inventory, holds, retention, t, format, { projectRetention }, deletionReview, deletion, reviewHistory] = await Promise.all([
    readProjectInventory(pool, scope).catch(() => undefined),
    listProjectHolds(pool, scope).catch(() => undefined),
    readProjectRetention(pool, scope).catch(() => undefined),
    getTranslations("projectRetention"), getFormatter(), getMessages(),
    getTranslations("projectDeletionReview"), getTranslations("integrityDeletion"), getTranslations("projectReviewHistory"),
  ])
  const currentHold = holds?.[0]
  const displayDate = (date: Date) => format.dateTime(date, { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })
  const reviewCount = (value: string | null) => value === null ? t("unscheduled") : t("reviewCount", { count: Number(value) })
  if (inventory === null) notFound()
  const categories = [
    ["Contracts", inventory?.contracts], ["Saved revisions", inventory?.revisions],
    ["Named snapshots", inventory?.snapshots], ["Internal notes", inventory?.notes],
    ["Stored integrity runs", inventory?.checks],
  ]

  return <IdentityShell wide actions={<SignOutButton />}>
    <Link href={`/workspace/${organisationId}/projects/${projectId}`} className="workspace-back">
      <ArrowLeft size={16} aria-hidden="true" /> Back to {settings.name}
    </Link>
    <header className="workspace-intro">
      <h1>Project settings</h1>
      <Link href={`/workspace/${organisationId}/projects/${projectId}/settings/review-history`} prefetch={false}
        className="text-sm font-medium text-primary underline underline-offset-2">{reviewHistory("title")}</Link>
    </header>
    {!settings.archivedAt && <NameForm label="Project name" initialName={settings.name} nameLimit={projectNameLimit}
      createLabel="Save name" pendingLabel="Saving…"
      action={saveProjectName.bind(null, organisationId, projectId, settings.version)} />}
    <section className="workspace-projects" aria-labelledby="project-archive-title">
      <h2 id="project-archive-title">Project archive</h2>
      <p role="status">{settings.archivedAt ? "Archived · Read only" : "Active"}</p>
      <ProjectArchiveForm key={settings.version} archived={Boolean(settings.archivedAt)}
        action={saveProjectArchive.bind(null, organisationId, projectId, settings.version, !settings.archivedAt)} />
    </section>
    <section className="workspace-projects" aria-labelledby="project-inventory-title">
      <h2 id="project-inventory-title">Data held in this project</h2>
      {inventory ? <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {categories.map(([label, count]) => <div key={label}>
          <dt className="text-sm text-muted-foreground">{label}</dt>
          <dd className="text-lg font-semibold tabular-nums">{count}</dd>
        </div>)}
      </dl> : <p role="status">The project inventory is unavailable. Reopen settings to try again.</p>}
      <Link href={`/workspace/${organisationId}/projects/${projectId}/settings/deletion-review`} prefetch={false}
        className="text-sm font-medium text-primary underline underline-offset-2">{deletionReview("open")}</Link>
    </section>
    <section className="workspace-projects" aria-labelledby="project-hold-title">
      <h2 id="project-hold-title">Preservation hold</h2>
      {holds ? <>
        <p role="status">{currentHold?.active ? "Hold active" : "No active hold"}</p>
        <ProjectHoldForm key={currentHold?.version ?? 0} active={Boolean(currentHold?.active)} reasonLimit={holdReasonLimit}
          action={savePreservationHold.bind(null, organisationId, projectId, currentHold?.version ?? 0, randomUUID(), !currentHold?.active)} />
        {holds.length > 0 && <ol className="organisation-list" aria-label="Hold history">
          {holds.map(event => <li key={event.version} className="version-row">
            <div className="organisation-title">
              <strong>{event.active ? "Hold placed" : "Hold released"}</strong>
              <span>{event.author} · <time dateTime={event.recordedAt.toISOString()}>{utcDate.format(event.recordedAt)} UTC</time></span>
              <p className="whitespace-pre-wrap">{event.reason}</p>
            </div>
          </li>)}
        </ol>}
      </> : <p role="status">The hold history is unavailable. Reopen settings to try again.</p>}
    </section>
    <section className="workspace-projects" aria-labelledby="project-retention-title">
      <h2 id="project-retention-title">{t("title")}</h2>
      <div className="flex flex-wrap gap-4">
        <Link href={`/workspace/${organisationId}/projects/${projectId}/settings/check-deletions`} prefetch={false}
          className="text-sm font-medium text-primary underline underline-offset-2">{deletion("open")}</Link>
        <Link href={`/workspace/${organisationId}/projects/${projectId}/settings/discussion-review`} prefetch={false}
          className="text-sm font-medium text-primary underline underline-offset-2">{t("openDiscussionReview")}</Link>
      </div>
      {retention ? <>
        <p id="project-retention-help">{t("help")}</p>
        <NextIntlClientProvider messages={{ projectRetention }}>
          <ProjectRetentionForm key={retention.version} periods={retention}
            action={saveRetentionPeriods.bind(null, organisationId, projectId, retention.version, randomUUID())} />
        </NextIntlClientProvider>
        {retention.recordedAt && retention.author && <p className="text-sm text-muted-foreground">
          {t("savedBy", { author: retention.author })} · <time dateTime={retention.recordedAt.toISOString()}>{displayDate(retention.recordedAt)} UTC</time>
        </p>}
        {retention.held ? <p role="status">{t("onHold")}</p> : <dl className="grid gap-3 sm:grid-cols-3">
          <div>
            <dt className="text-sm text-muted-foreground">{t("archiveReview")}</dt>
            <dd>{retention.archiveReviewAt ? <>
              {retention.archiveDue && <strong>{t("reviewDue")} · </strong>}
              <time dateTime={retention.archiveReviewAt.toISOString()}>{displayDate(retention.archiveReviewAt)} UTC</time>
            </> : retention.archiveDays === null ? t("unscheduled") : t("startsOnArchive")}</dd>
          </div>
          <div>
            <dt className="text-sm text-muted-foreground">{t("discussionReview")}</dt>
            <dd>{reviewCount(retention.discussionsDue)}</dd>
          </div>
          <div>
            <dt className="text-sm text-muted-foreground">{t("checkReview")}</dt>
            <dd>{reviewCount(retention.checksDue)}</dd>
          </div>
        </dl>}
      </> : <p role="status">{t("loadFailed")}</p>}
    </section>
  </IdentityShell>
}
