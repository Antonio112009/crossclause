// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import { ArrowLeft } from "lucide-react"
import Link from "next/link"
import { notFound } from "next/navigation"
import { getFormatter, getTranslations } from "next-intl/server"
import { workspaceIdentity } from "@/app/_identity"
import { IdentityUnavailable } from "@/components/identity-shell"
import { WorkspaceShell } from "@/app/workspace/_shell"
import { validUuid } from "@/server/organisations"
import { discussionReviewCursor, listDueDiscussions } from "@/server/project-retention"
import { DeletionConfirmationForm } from "../deletion-confirmation-form"
import { confirmDiscussionDeletion } from "./actions"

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
  const date = (value: string) => {
    const at = new Date(value)
    return <time dateTime={at.toISOString()}>
      {format.dateTime(at, { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })} UTC
    </time>
  }
  return <WorkspaceShell organisationId={organisationId} projectId={projectId}>
    <Link href={settingsHref + "#project-retention-title"} className="workspace-back">
      <ArrowLeft size={16} aria-hidden="true" /> {t("back")}
    </Link>
    <header className="workspace-intro"><h1>{t("title")}</h1>
      <Link href={reviewHref + "/completed"} className="text-sm font-medium text-primary underline" prefetch={false}>
        {t("history")}
      </Link>
    </header>
    {review.held ? <p role="status">{retention("onHold")}</p> : !review.scheduled ?
      <p role="status">{retention("unscheduled")}</p> : <section className="workspace-projects" aria-label={t("title")}>
        {review.discussions.length ? <ul className="organisation-list">
          {review.discussions.map(({ contract, activityAt, replies, confirmation, ...selection }) => {
            const { contractId, noteId, revision, reactions } = selection
            return <li key={contractId + "." + noteId} className="version-row">
              <div className="organisation-title">
                <strong>{contract}</strong>
                <span>{t("revision", { revision })}</span>
                <span>{t.rich("activity", { time: () => date(activityAt) })}</span>
                <span>{t("replies", { count: replies })} · {t("reactions", { count: reactions })}</span>
                <Link href={`${projectHref}/contracts/${contractId}/notes#note-${noteId}`} prefetch={false}>{t("open")}</Link>
                {confirmation ? <div role="status">
                  <p>{t.rich("recorded", { author: confirmation.author, time: () => date(confirmation.recordedAt) })}</p>
                  <p>{t("reference")} <code>{confirmation.requestId}</code></p>
                </div> : <details>
                  <summary className="cursor-pointer text-primary">{t("request")}</summary>
                  <DeletionConfirmationForm
                    action={confirmDiscussionDeletion.bind(null, organisationId, projectId, selection, randomUUID(), before)}
                    confirm={t("confirm")} submitLabel={t("submit")} pendingLabel={t("saving")} />
                </details>}
              </div>
            </li>
          })}
        </ul> : <p className="projects-empty" role="status">{t("empty")}</p>}
        {(before || review.next) && <nav aria-label={t("pages")} className="flex flex-wrap gap-4">
          {before && <Link className="workspace-back" href={reviewHref}>{t("firstPage")}</Link>}
          {review.next && <Link className="workspace-back" href={reviewHref + "?before=" + review.next}>{t("nextPage")}</Link>}
        </nav>}
      </section>}
  </WorkspaceShell>
}
