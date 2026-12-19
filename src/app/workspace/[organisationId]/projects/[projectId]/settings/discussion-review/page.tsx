// SPDX-License-Identifier: AGPL-3.0-only
import { ArrowLeft } from "lucide-react"
import Link from "next/link"
import { notFound } from "next/navigation"
import { getFormatter, getTranslations } from "next-intl/server"
import { workspaceIdentity } from "@/app/_identity"
import { SignOutButton } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { validUuid } from "@/server/organisations"
import { discussionReviewCursor, listDueDiscussions } from "@/server/project-retention"

export default async function DiscussionReviewPage({ params, searchParams }: {
  params: Promise<{ organisationId: string; projectId: string }>
  searchParams: Promise<{ before?: string | string[] }>
}) {
  const { organisationId, projectId } = await params
  const identity = await workspaceIdentity(organisationId)
  if (!identity) return <IdentityUnavailable />
  if (![organisationId, projectId].every(validUuid)) notFound()

  const before = discussionReviewCursor((await searchParams).before)
  const scope = { organisationId, projectId, actorId: identity.actor.id }
  const [review, t, retention, format] = await Promise.all([
    listDueDiscussions(identity.runtime.applicationPool, scope, before).catch(() => undefined),
    getTranslations("discussionRetentionReview"), getTranslations("projectRetention"), getFormatter(),
  ])
  if (review === undefined) return <IdentityUnavailable />
  if (!review) notFound()

  const projectHref = `/workspace/${organisationId}/projects/${projectId}`
  const settingsHref = projectHref + "/settings"
  const reviewHref = settingsHref + "/discussion-review"
  return <IdentityShell wide actions={<SignOutButton />}>
    <Link href={settingsHref + "#project-retention-title"} className="workspace-back">
      <ArrowLeft size={16} aria-hidden="true" /> {t("back")}
    </Link>
    <header className="workspace-intro"><h1>{t("title")}</h1></header>
    {review.held ? <p role="status">{retention("onHold")}</p> : !review.scheduled ?
      <p role="status">{retention("unscheduled")}</p> : <section className="workspace-projects" aria-label={t("title")}>
        {review.discussions.length ? <ul className="organisation-list">
          {review.discussions.map(discussion => <li key={discussion.contractId + "." + discussion.noteId} className="version-row">
            <div className="organisation-title">
              <strong>{discussion.contract}</strong>
              <span>{t("revision", { revision: discussion.revision })}</span>
              <span>{t.rich("activity", {
                time: () => <time dateTime={new Date(discussion.activityAt).toISOString()}>
                  {format.dateTime(new Date(discussion.activityAt), { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })} UTC
                </time>,
              })}</span>
              <span>{t("replies", { count: discussion.replies })} · {t("reactions", { count: discussion.reactions })}</span>
            </div>
            <Link href={`${projectHref}/contracts/${discussion.contractId}/notes#note-${discussion.noteId}`} prefetch={false}>
              {t("open")}
            </Link>
          </li>)}
        </ul> : <p className="projects-empty" role="status">{t("empty")}</p>}
        {before && <Link className="workspace-back" href={reviewHref}>{t("firstPage")}</Link>}
        {review.next && <Link className="workspace-back" href={reviewHref + "?before=" + review.next}>{t("nextPage")}</Link>}
      </section>}
  </IdentityShell>
}
