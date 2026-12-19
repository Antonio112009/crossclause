// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import Link from "next/link"
import { notFound } from "next/navigation"
import { getFormatter, getTranslations } from "next-intl/server"
import { ArrowLeft } from "lucide-react"
import { workspaceIdentity } from "@/app/_identity"
import { SignOutButton } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { integrityDeletionCursor, listIntegrityDeletionCandidates } from "@/server/integrity-deletion-requests"
import { validUuid } from "@/server/organisations"
import { readProjectRetention } from "@/server/project-retention"
import { confirmIntegrityDeletion } from "./actions"
import { IntegrityDeletionConfirmationForm } from "./confirmation-form"

export default async function IntegrityDeletionPage({ params, searchParams }: {
  params: Promise<{ organisationId: string; projectId: string }>
  searchParams: Promise<{ after?: string | string[] }>
}) {
  const [{ organisationId, projectId }, { after }] = await Promise.all([params, searchParams])
  if (!validUuid(organisationId) || !validUuid(projectId)) notFound()
  const cursor = typeof after === "string" ? integrityDeletionCursor(after) : null
  if (after !== undefined && !cursor) notFound()
  const afterKey = typeof after === "string" ? after : undefined
  const settings = `/workspace/${organisationId}/projects/${projectId}/settings`
  const path = settings + "/check-deletions"
  const identity = await workspaceIdentity(organisationId, path)
  if (!identity) return <IdentityUnavailable />

  const scope = { organisationId, projectId, actorId: identity.actor.id }
  const pool = identity.runtime.applicationPool
  const retention = await readProjectRetention(pool, scope).catch(() => undefined)
  if (retention === undefined) return <IdentityUnavailable />
  if (retention === null) notFound()
  const [review, t, format] = await Promise.all([
    listIntegrityDeletionCandidates(pool, scope, cursor).catch(() => undefined),
    getTranslations("integrityDeletion"), getFormatter(),
  ])
  const date = (value: Date) => format.dateTime(value, { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })

  return <IdentityShell wide actions={<SignOutButton />}>
    <Link href={settings} className="workspace-back">
      <ArrowLeft size={16} aria-hidden="true" /> {t("back")}
    </Link>
    <header className="workspace-intro">
      <h1>{t("title")}</h1>
      <p>{t("help")}</p>
      <Link href={path + "/completed"} className="text-primary underline" prefetch={false}>{t("history")}</Link>
    </header>
    <div className="workspace-projects">
      {retention.held ? <p role="status">{t("held")}</p>
        : !review ? <p role="status">{t("loadFailed")}</p>
        : review.candidates.length === 0 ? <p role="status">{t("empty")}</p>
        : <ul className="organisation-list">
          {review.candidates.map(item => {
            const { contractId, runId, policyVersion, holdVersion } = item
            const headingId = "check-deletion-" + contractId + "-" + runId
            return <li key={headingId} className="version-row">
              <article aria-labelledby={headingId} className="organisation-title">
                <h2 id={headingId}>{item.contractTitle}</h2>
                <p>{t("snapshot", { name: item.snapshotName, revision: item.revision })}</p>
                <p>{t("completedAt")} <time dateTime={item.completedAt.toISOString()}>{date(item.completedAt)} UTC</time></p>
                <p>{t("retries", { count: Number(item.retryCount) })}</p>
                {item.requestedAt && item.author && item.requestId ? <>
                  <p role="status">
                    {t("recorded", { author: item.author })}{" "}
                    <time dateTime={item.requestedAt.toISOString()}>{date(item.requestedAt)} UTC</time>
                  </p>
                  <p>{t("requestReference")} <code>{item.requestId}</code></p>
                </> : <IntegrityDeletionConfirmationForm
                  action={confirmIntegrityDeletion.bind(null, organisationId, projectId, { contractId, runId, policyVersion, holdVersion },
                    randomUUID(), afterKey)}
                  confirm={t("confirm")} submitLabel={t("submit")} pendingLabel={t("saving")} />}
              </article>
            </li>
          })}
        </ul>}
      {!retention.held && (cursor || review?.next) && <nav aria-label={t("pages")} className="flex flex-wrap gap-4">
        {cursor && <Link href={path} className="text-primary underline">{t("firstPage")}</Link>}
        {review?.next && <Link href={path + "?after=" + encodeURIComponent(review.next)} className="text-primary underline">{t("nextPage")}</Link>}
      </nav>}
    </div>
  </IdentityShell>
}
