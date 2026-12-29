// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import Link from "next/link"
import { notFound } from "next/navigation"
import { getFormatter, getTranslations } from "next-intl/server"
import { ArrowLeft } from "lucide-react"
import { workspaceIdentity } from "@/app/_identity"
import { IdentityUnavailable } from "@/components/identity-shell"
import { WorkspaceShell } from "@/app/workspace/_shell"
import { validUuid } from "@/server/organisations"
import { readProjectDeletionReview } from "@/server/projects"
import { DeletionConfirmationForm } from "../deletion-confirmation-form"
import { confirmArchivedProjectDeletion } from "./actions"

function ReviewCounts({ entries }: { entries: [string, string][] }) {
  return <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
    {entries.map(([label, count]) => <div key={label}>
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-lg font-semibold tabular-nums">{count}</dd>
    </div>)}
  </dl>
}

export default async function ProjectDeletionReviewPage({ params }: {
  params: Promise<{ organisationId: string; projectId: string }>
}) {
  const { organisationId, projectId } = await params
  if (!validUuid(organisationId) || !validUuid(projectId)) notFound()
  const settings = `/workspace/${organisationId}/projects/${projectId}/settings`
  const identity = await workspaceIdentity(organisationId, settings + "/deletion-review")
  if (!identity) return <IdentityUnavailable />

  const [review, t, format] = await Promise.all([
    readProjectDeletionReview(identity.runtime.applicationPool, { organisationId, projectId, actorId: identity.actor.id })
      .catch(() => undefined),
    getTranslations("projectDeletionReview"),
    getFormatter(),
  ])
  if (review === null) notFound()
  const inventory = review?.inventory
  const formatReviewTime = (time: Date) => format.dateTime(time, {
    dateStyle: "medium", timeStyle: "short", timeZone: "UTC",
  }) + " UTC"

  return <WorkspaceShell organisationId={organisationId} projectId={projectId}>
    <Link href={settings} className="workspace-back">
      <ArrowLeft size={16} aria-hidden="true" /> {t("back")}
    </Link>
    <header className="workspace-intro">
      <h1>{t("title")}</h1>
      {review && <p className="[overflow-wrap:anywhere]">{review.name}</p>}
    </header>
    {review && inventory ? <>
      <div className="workspace-projects">
        <p>{t(review.archivedAt ? "archived" : "active")}</p>
        <p role="status">{t(review.held ? "holdActive" : "noHold")}</p>
        {review.reviewAt ? <p>{t(review.due ? "dueAt" : "scheduledAt")}{" "}
          <time dateTime={review.reviewAt.toISOString()}>{formatReviewTime(review.reviewAt)}</time>
        </p> : review.archivedAt && !review.held && <p>{t("unscheduled")}</p>}
        <p className="text-sm text-muted-foreground">{t("reviewedAt")}{" "}
          <time dateTime={review.reviewedAt.toISOString()}>{formatReviewTime(review.reviewedAt)}</time>
        </p>
      </div>
      <section className="workspace-projects" aria-labelledby="review-project-data">
        <h2 id="review-project-data">{t("projectData")}</h2>
        <ReviewCounts entries={[
          [t("contracts"), inventory.contracts], [t("revisions"), inventory.revisions],
          [t("snapshots"), inventory.snapshots], [t("notes"), inventory.notes], [t("checks"), inventory.checks],
          [t("indexedClauses"), inventory.indexedClauses], [t("exportEvents"), inventory.exportEvents],
          [t("usedTemplateVersions"), inventory.usedTemplateVersions],
        ]} />
      </section>
      <section className="workspace-projects" aria-labelledby="review-organisation-data">
        <h2 id="review-organisation-data">{t("organisationData")}</h2>
        <p>{t("sharedData")}</p>
        <ReviewCounts entries={[
          [t("linkedClients"), inventory.linkedClients], [t("pinnedLetterheadVersions"), inventory.pinnedLetterheadVersions],
          [t("pinnedLogos"), inventory.pinnedLogos],
        ]} />
      </section>
      <section className="workspace-projects" aria-labelledby="review-other-data">
        <h2 id="review-other-data">{t("separateChecks")}</h2>
        <ul className="ml-5 list-disc space-y-2">
          <li>{t("privateConversations")}</li>
          <li>{t("backups")}</li>
        </ul>
      </section>
      {review.selection && <section className="workspace-projects" aria-labelledby="review-deletion-request">
        <h2 id="review-deletion-request">{t("requestTitle")}</h2>
        {review.requestId ? <p role="status">{t("recorded")}{" "}
          <code className="[overflow-wrap:anywhere]">{review.requestId}</code>
        </p> : <>
          <p>{t("requestHelp")}</p>
          <DeletionConfirmationForm
            action={confirmArchivedProjectDeletion.bind(null, organisationId, projectId, review.selection, randomUUID())}
            confirm={t("confirm")} submitLabel={t("recordRequest")} pendingLabel={t("recording")} />
        </>}
      </section>}
    </> : <p role="status">{t("unavailable")}</p>}
  </WorkspaceShell>
}
