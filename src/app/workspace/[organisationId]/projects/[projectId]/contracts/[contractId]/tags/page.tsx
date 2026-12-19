// SPDX-License-Identifier: AGPL-3.0-only
import { Tags as PageIcon } from "lucide-react"
import { ArrowLeft } from "lucide-react"
import Link from "next/link"
import { notFound } from "next/navigation"
import { workspaceIdentity } from "@/app/_identity"
import { SignOutButton } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { NameForm } from "@/components/name-form"
import { contractTagLimit } from "@/lib/contract-tags"
import { listContractTags } from "@/server/contract-tags"
import { readContract } from "@/server/contracts"
import { validUuid } from "@/server/organisations"
import { updateContractTag } from "../../../actions"
import { RemoveTagForm } from "./remove-tag-form"

export default async function ContractTagsPage({ params }: {
  params: Promise<{ organisationId: string; projectId: string; contractId: string }>
}) {
  const { organisationId, projectId, contractId } = await params
  if (![organisationId, projectId, contractId].every(validUuid)) notFound()
  const identity = await workspaceIdentity(organisationId)
  if (!identity) return <IdentityUnavailable />
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  const pool = identity.runtime.applicationPool
  const result = await Promise.all([readContract(pool, scope), listContractTags(pool, scope, contractId)]).catch(() => null)
  if (!result) return <IdentityUnavailable />
  const [contract, tags] = result
  if (!contract) notFound()
  const labels = tags.get(contractId) ?? []
  const contractHref = `/workspace/${organisationId}/projects/${projectId}/contracts/${contractId}`

  return <IdentityShell wide actions={<SignOutButton />}>
    <Link href={contractHref} className="workspace-back"><ArrowLeft size={16} aria-hidden="true" /> Back to contract</Link>
    <header className="workspace-intro"><h1><PageIcon aria-hidden="true" className="page-icon" />Contract tags</h1><p>{contract.title}</p></header>
    <section className="workspace-projects" aria-labelledby="contract-tags-heading">
      <h2 id="contract-tags-heading">Tags</h2>
      {contract.canEdit && <NameForm key={JSON.stringify(labels)}
        action={updateContractTag.bind(null, organisationId, projectId, contractId, null)}
        label="Tag label" nameLimit={contractTagLimit} createLabel="Add tag" pendingLabel="Adding…" />}
      {labels.length > 0 ? <ul className="organisation-list">
        {labels.map(label => <li key={label} className="version-row">
          <strong>{label}</strong>
          {contract.canEdit && <RemoveTagForm label={label}
            action={updateContractTag.bind(null, organisationId, projectId, contractId, label)} />}
        </li>)}
      </ul> : <p className="projects-empty">No tags on this contract.</p>}
    </section>
  </IdentityShell>
}
