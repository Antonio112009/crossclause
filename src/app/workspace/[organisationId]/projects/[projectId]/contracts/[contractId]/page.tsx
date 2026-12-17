// SPDX-License-Identifier: AGPL-3.0-only
import { notFound } from "next/navigation"
import { workspaceIdentity } from "@/app/_identity"
import { ContractWorkspace } from "@/components/contract-workspace"
import { IdentityUnavailable } from "@/components/identity-shell"
import { readContract } from "@/server/contracts"
import { readOrganisation, validUuid } from "@/server/organisations"
import { readProject } from "@/server/projects"
import { writeContract } from "../../actions"

export default async function ContractPage({ params }: { params: Promise<{ organisationId: string; projectId: string; contractId: string }> }) {
  const identity = await workspaceIdentity()
  if (!identity) return <IdentityUnavailable />
  const { organisationId, projectId, contractId } = await params
  if (![organisationId, projectId, contractId].every(validUuid)) notFound()

  const pool = identity.runtime.applicationPool
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  const context = await Promise.all([
    readContract(pool, scope),
    readProject(pool, scope, projectId),
    readOrganisation(pool, scope),
  ]).catch(() => null)
  if (!context) return <IdentityUnavailable />
  const [contract, project, organisation] = context
  if (!contract || !project || !organisation) notFound()

  return <ContractWorkspace initial={contract.draft} stored={{
    title: contract.title,
    organisation: organisation.name,
    project: project.name,
    projectHref: `/workspace/${organisationId}/projects/${projectId}`,
    versionsHref: `/workspace/${organisationId}/projects/${projectId}/contracts/${contractId}/versions`,
    revision: contract.revision,
    savedAt: contract.savedAt.toISOString(),
    canEdit: contract.canEdit,
    save: writeContract.bind(null, organisationId, projectId, contractId),
  }} />
}
