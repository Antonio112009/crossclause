// SPDX-License-Identifier: AGPL-3.0-only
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
  searchParams: Promise<{ contract?: string | string[]; clause?: string | string[]; sourceProject?: string | string[] }>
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
  const [t, { clauseImpact, clauseLink, linkMap, projectLinkMap, wordingTrial, proposalImpact, memoryDashboard, modelChat }, { contract, clause, sourceProject }] =
    await Promise.all([getTranslations("projectLinkMap"), getMessages(), searchParams])
  // A linked contract can belong to another project. Only select within the authorised map.
  const origin = typeof sourceProject === "string" && validUuid(sourceProject) ? sourceProject : projectId
  const selected = typeof contract === "string" && validUuid(contract)
    ? map.contracts.find(item => item.id === `${origin}/${contract}`.toLowerCase()) : undefined
  const start = selected && isClauseId(clause) ? nodeKey(selected.id, clause) : undefined

  return <RecheckOnRestore><WorkspaceShell organisationId={organisationId} projectId={projectId} overview>
    <header className="workspace-intro"><h1>{t("title")}</h1><p>{t("description")}</p></header>
    <NextIntlClientProvider messages={{ clauseImpact, clauseLink, linkMap, projectLinkMap, wordingTrial, proposalImpact, memoryDashboard, modelChat }}>
      <ProjectLinkMap key={start} map={map} start={start} />
    </NextIntlClientProvider>
  </WorkspaceShell></RecheckOnRestore>
}
