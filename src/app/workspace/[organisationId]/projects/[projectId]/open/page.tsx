// SPDX-License-Identifier: AGPL-3.0-only
import type { Metadata } from "next"
import { notFound } from "next/navigation"
import { getTranslations } from "next-intl/server"
import { workspaceIdentity } from "@/app/_identity"
import { WorkspaceShell } from "@/app/workspace/_shell"
import { ContractChooser, NewTabStrip } from "@/components/contract-chooser"
import { IdentityUnavailable } from "@/components/identity-shell"
import { RecheckOnRestore } from "@/components/recheck-on-restore"
import { contractTabStorageKey } from "@/lib/contract-tabs"
import { readOrganisation, validUuid } from "@/server/organisations"
import { readProject } from "@/server/projects"

export async function generateMetadata(): Promise<Metadata> {
  return { title: (await getTranslations("editorTabs"))("newTab") }
}

export default async function NewTabPage({ params }: { params: Promise<{ organisationId: string; projectId: string }> }) {
  const { organisationId, projectId } = await params
  const identity = await workspaceIdentity(organisationId)
  if (!identity) return <IdentityUnavailable />
  if (![organisationId, projectId].every(validUuid)) notFound()

  const pool = identity.runtime.applicationPool
  const scope = { organisationId, projectId, actorId: identity.actor.id }
  const access = await Promise.all([readProject(pool, scope, projectId), readOrganisation(pool, scope)]).catch(() => null)
  if (!access) return <IdentityUnavailable />
  const [project, organisation] = access
  if (!project || !organisation) notFound()
  const href = `/workspace/${organisation.id}/projects/${project.id}`

  return <RecheckOnRestore><WorkspaceShell organisationId={organisationId} projectId={projectId}
    strip={<NewTabStrip projectHref={href} organisationId={organisation.id} storageKey={contractTabStorageKey(identity.actor.id, organisation.id)} />}>
    <ContractChooser organisationId={organisation.id} project={{ id: project.id, name: project.name, href }}
      canCreate={!project.archivedAt && (organisation.role === "owner" || organisation.role === "editor")} />
  </WorkspaceShell></RecheckOnRestore>
}
