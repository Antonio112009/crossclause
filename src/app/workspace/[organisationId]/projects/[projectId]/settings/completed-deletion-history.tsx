// SPDX-License-Identifier: AGPL-3.0-only
import Link from "next/link"
import { notFound } from "next/navigation"
import { getFormatter, getTranslations } from "next-intl/server"
import { ArrowLeft } from "lucide-react"
import { workspaceIdentity } from "@/app/_identity"
import { SignOutButton } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { listCompletedRetentionDeletions, type RetentionResource } from "@/server/retention-deletion-history"
import { validUuid } from "@/server/organisations"

export type DeletionHistoryPageProps = {
  params: Promise<{ organisationId: string; projectId: string }>
  searchParams: Promise<{ before?: string | string[] }>
}

export async function CompletedDeletionHistory({ params, searchParams, resource }: DeletionHistoryPageProps & {
  resource: RetentionResource
}) {
  const [{ organisationId, projectId }, { before }] = await Promise.all([params, searchParams])
  if (!validUuid(organisationId) || !validUuid(projectId)) notFound()
  if (before !== undefined && (typeof before !== "string" || !validUuid(before))) notFound()
  const reviewSection = resource === "checks" ? "check-deletions" : "discussion-review"
  const review = `/workspace/${organisationId}/projects/${projectId}/settings/${reviewSection}`
  const path = review + "/completed"
  const identity = await workspaceIdentity(organisationId, path)
  if (!identity) return <IdentityUnavailable />

  const scope = { organisationId, projectId, actorId: identity.actor.id }
  const [results, t, format] = await Promise.all([
    listCompletedRetentionDeletions(identity.runtime.applicationPool, scope, resource, before ?? null).catch(() => undefined),
    getTranslations("deletionHistory"), getFormatter(),
  ])
  if (results === null) notFound()
  const date = (value: Date) => format.dateTime(value, { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })
  const checkedAt = Date.now()

  return <IdentityShell wide actions={<SignOutButton />}>
    <Link href={review} className="workspace-back" prefetch={false}>
      <ArrowLeft size={16} aria-hidden="true" /> {t("back")}
    </Link>
    <header className="workspace-intro">
      <h1>{t(resource === "checks" ? "title" : "discussionTitle")}</h1>
      <p>{t("scope")}</p>
    </header>
    <div className="workspace-projects">
      {!results ? <p role="status">{t("unavailable")}</p>
        : results.completed.length === 0 ? <p role="status">{t("empty")}</p>
        : <ol className="organisation-list">
          {results.completed.map(item => {
            const heading = "completed-deletion-" + item.requestId
            return <li key={item.requestId} className="version-row">
              <article aria-labelledby={heading} className="organisation-title">
                <h2 id={heading}>{item.contractTitle ?? t("contractUnavailable")}</h2>
                <p>{t("request")} <code>{item.requestId}</code></p>
                <p>{t("deleted")} <time dateTime={item.completedAt.toISOString()}>{date(item.completedAt)} UTC</time></p>
                {item.inspectedAt ? <>
                  <p>{t("inspected")} <time dateTime={item.inspectedAt.toISOString()}>{date(item.inspectedAt)} UTC</time></p>
                  {item.affectedArchives !== null && <p>{t("affected", { count: item.affectedArchives })}</p>}
                  {item.state === "dated" && item.lastExpiryAt ? <p>
                    {t(item.lastExpiryAt.getTime() <= checkedAt ? "pastExpiry" : "expiry")}{" "}
                    <time dateTime={item.lastExpiryAt.toISOString()}>{date(item.lastExpiryAt)} UTC</time>
                  </p> : <p>{t(item.state === "none" ? "none" : "unknown")}</p>}
                </> : <p>{t("unpublished")}</p>}
              </article>
            </li>
          })}
        </ol>}
      {(before || results?.next) && <nav aria-label={t("pages")} className="flex flex-wrap gap-4">
        {before && <Link href={path} className="text-primary underline" prefetch={false}>{t("newest")}</Link>}
        {results?.next && <Link href={path + "?before=" + encodeURIComponent(results.next)} className="text-primary underline" prefetch={false}>{t("older")}</Link>}
      </nav>}
    </div>
  </IdentityShell>
}
