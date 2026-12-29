// SPDX-License-Identifier: AGPL-3.0-only
import { notFound } from "next/navigation"
import { getTranslations } from "next-intl/server"
import { workspaceIdentity } from "@/app/_identity"
import { IdentityUnavailable } from "@/components/identity-shell"
import { RetentionDeletionHistory } from "@/components/retention-deletion-history"
import { validUuid } from "@/server/organisations"
import { listCompletedProjectDeletions } from "@/server/retention-deletion-history"

export default async function ProjectDeletionsPage({ params, searchParams }: {
  params: Promise<{ organisationId: string }>
  searchParams: Promise<{ before?: string | string[] }>
}) {
  const [{ organisationId }, { before }] = await Promise.all([params, searchParams])
  if (!validUuid(organisationId)) notFound()
  if (before !== undefined && (typeof before !== "string" || !validUuid(before))) notFound()
  const organisation = `/workspace/${organisationId}`
  const path = organisation + "/project-deletions"
  const identity = await workspaceIdentity(organisationId, path)
  if (!identity) return <IdentityUnavailable />

  const scope = { organisationId, actorId: identity.actor.id }
  const [results, t] = await Promise.all([
    listCompletedProjectDeletions(identity.runtime.applicationPool, scope, before ?? null).catch(() => undefined),
    getTranslations("deletionHistory"),
  ])
  if (results === null) notFound()

  return <RetentionDeletionHistory organisationId={organisationId} title={t("projectTitle")} back={organisation} backLabel={t("projectBack")}
    path={path} before={before} next={results?.next}
    items={results?.completed.map(item => ({ ...item, id: item.operationId, title: t("projectReference", { id: item.projectId }) }))} />
}
