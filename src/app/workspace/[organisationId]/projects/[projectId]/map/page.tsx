// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import { notFound } from "next/navigation"
import { NextIntlClientProvider } from "next-intl"
import { getMessages, getTranslations } from "next-intl/server"
import { workspaceIdentity } from "@/app/_identity"
import { WorkspaceShell } from "@/app/workspace/_shell"
import { IdentityUnavailable } from "@/components/identity-shell"
import { ProjectLinkMap } from "@/components/project-link-map"
import { RecheckOnRestore } from "@/components/recheck-on-restore"
import { isClauseId } from "@/lib/contract"
import { nodeKey } from "@/lib/project-link-map"
import { validUuid } from "@/server/organisations"
import { readProjectLinkMap } from "@/server/project-link-map"
import { readProject } from "@/server/projects"

export default async function ProjectMapPage({ params, searchParams }: {
  params: Promise<{ organisationId: string; projectId: string }>
  searchParams: Promise<{ contract?: string | string[]; clause?: string | string[] }>
}) {
  const { organisationId, projectId } = await params
  const identity = await workspaceIdentity(organisationId)
  if (!identity) return <IdentityUnavailable />
  if (![organisationId, projectId].every(validUuid)) notFound()

  const pool = identity.runtime.applicationPool
  const scope = { organisationId, projectId, actorId: identity.actor.id }
  const found = await Promise.all([readProject(pool, scope, projectId), readProjectLinkMap(pool, scope)]).catch(() => null)
  if (!found) return <IdentityUnavailable />
  const [project, map] = found
  if (!project) notFound()
  const [t, { clauseImpact, clauseLink, linkMap, projectLinkMap }, { contract, clause }] =
    await Promise.all([getTranslations("projectLinkMap"), getMessages(), searchParams])
  const start = typeof contract === "string" && isClauseId(clause)
    ? nodeKey(`${projectId}/${contract}`.toLowerCase(), clause) : undefined

  return <RecheckOnRestore version={randomUUID()}><WorkspaceShell organisationId={organisationId} projectId={projectId} overview>
    <header className="workspace-intro"><h1>{t("title")}</h1><p>{t("description")}</p></header>
    <NextIntlClientProvider messages={{ clauseImpact, clauseLink, linkMap, projectLinkMap }}>
      <ProjectLinkMap key={start} map={map} start={start} />
    </NextIntlClientProvider>
  </WorkspaceShell></RecheckOnRestore>
}
