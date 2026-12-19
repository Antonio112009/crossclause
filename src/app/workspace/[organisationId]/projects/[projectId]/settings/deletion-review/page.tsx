// SPDX-License-Identifier: AGPL-3.0-only
import Link from "next/link"
import { notFound } from "next/navigation"
import { getFormatter, getTranslations } from "next-intl/server"
import { ArrowLeft } from "lucide-react"
import { workspaceIdentity } from "@/app/_identity"
import { SignOutButton } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { validUuid } from "@/server/organisations"
import { readProjectDeletionReview } from "@/server/projects"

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

  return <IdentityShell wide actions={<SignOutButton />}>
    <Link href={settings} className="workspace-back">
      <ArrowLeft size={16} aria-hidden="true" /> {t("back")}
    </Link>
    <header className="workspace-intro">
      <h1>{t("title")}</h1>
      {review && <p className="[overflow-wrap:anywhere]">{review.name}</p>}
    </header>
    {review ? <>
      <div className="workspace-projects">
        <p>{t(review.archivedAt ? "archived" : "active")}</p>
        <p role="status">{t(review.held ? "holdActive" : "noHold")}</p>
        <p className="text-sm text-muted-foreground">{t("reviewedAt")}{" "}
          <time dateTime={review.reviewedAt.toISOString()}>{format.dateTime(review.reviewedAt, {
            dateStyle: "medium", timeStyle: "short", timeZone: "UTC",
          })} UTC</time>
        </p>
      </div>
      <section className="workspace-projects" aria-labelledby="review-project-data">
        <h2 id="review-project-data">{t("projectData")}</h2>
        <ReviewCounts entries={[
          [t("contracts"), review.contracts], [t("revisions"), review.revisions],
          [t("snapshots"), review.snapshots], [t("notes"), review.notes], [t("checks"), review.checks],
          [t("indexedClauses"), review.indexedClauses], [t("exportEvents"), review.exportEvents],
          [t("usedTemplateVersions"), review.usedTemplateVersions],
        ]} />
      </section>
      <section className="workspace-projects" aria-labelledby="review-organisation-data">
        <h2 id="review-organisation-data">{t("organisationData")}</h2>
        <p>{t("sharedData")}</p>
        <ReviewCounts entries={[
          [t("linkedClients"), review.linkedClients], [t("pinnedLetterheadVersions"), review.pinnedLetterheadVersions],
          [t("pinnedLogos"), review.pinnedLogos],
        ]} />
      </section>
      <section className="workspace-projects" aria-labelledby="review-other-data">
        <h2 id="review-other-data">{t("separateChecks")}</h2>
        <ul className="ml-5 list-disc space-y-2">
          <li>{t("privateConversations")}</li>
          <li>{t("backups")}</li>
        </ul>
      </section>
    </> : <p role="status">{t("unavailable")}</p>}
  </IdentityShell>
}
