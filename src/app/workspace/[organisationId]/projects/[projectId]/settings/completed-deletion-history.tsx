// SPDX-License-Identifier: AGPL-3.0-only
import { notFound } from "next/navigation"
import { getTranslations } from "next-intl/server"
import { workspaceIdentity } from "@/app/_identity"
import { IdentityUnavailable } from "@/components/identity-shell"
import { RetentionDeletionHistory } from "@/components/retention-deletion-history"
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
  const [results, t] = await Promise.all([
    listCompletedRetentionDeletions(identity.runtime.applicationPool, scope, resource, before ?? null).catch(() => undefined),
    getTranslations("deletionHistory"),
  ])
  if (results === null) notFound()
  return <RetentionDeletionHistory organisationId={organisationId} projectId={projectId} title={t(resource === "checks" ? "title" : "discussionTitle")}
    back={review} backLabel={t("back")} path={path} before={before} next={results?.next}
    items={results?.completed.map(item => ({ ...item, id: item.requestId, title: item.contractTitle ?? t("contractUnavailable") }))} />
}
