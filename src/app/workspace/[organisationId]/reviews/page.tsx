// SPDX-License-Identifier: AGPL-3.0-only
import { ClipboardCheck as PageIcon } from "lucide-react"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { workspaceIdentity } from "@/app/_identity"
import { SignOutButton } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { readOrganisation, validUuid } from "@/server/organisations"
import { pendingOrganisationSnapshotReviews } from "@/server/pending-snapshot-reviews"

export default async function OrganisationReviewsPage({ params }: { params: Promise<{ organisationId: string }> }) {
  const { organisationId } = await params
  if (!validUuid(organisationId)) notFound()
  const href = `/workspace/${organisationId}`
  const identity = await workspaceIdentity(organisationId, href + "/reviews")
  if (!identity) return <IdentityUnavailable />

  const pool = identity.runtime.applicationPool
  const scope = { organisationId, actorId: identity.actor.id }
  const organisation = await readOrganisation(pool, scope).catch(() => undefined)
  if (organisation === undefined) return <IdentityUnavailable />
  if (!organisation || (organisation.role !== "owner" && organisation.role !== "reviewer")) notFound()
  const contracts = await pendingOrganisationSnapshotReviews(pool, scope).catch(() => undefined)
  if (contracts === null) notFound()

  return <IdentityShell wide actions={<SignOutButton />}>
    <Link href={href} className="workspace-back"><ArrowLeft size={16} aria-hidden="true" /> Back to {organisation.name}</Link>
    <header className="workspace-intro"><h1><PageIcon aria-hidden="true" className="page-icon" />Contracts awaiting my review</h1><p>{organisation.name}</p></header>
    {contracts === undefined ? <p role="status">The review queue is unavailable.</p> : contracts.length ?
      <ul className="organisation-list">
        {contracts.map(contract => <li key={`${contract.projectId}/${contract.contractId}`} className="version-row">
          <div className="organisation-title">
            <h2>{contract.title}</h2><p>{contract.project}</p>
            <ul>{contract.snapshots.map(snapshot => <li key={snapshot.snapshotId}>
              <Link className="stored-project-link" href={`${href}/projects/${contract.projectId}/contracts/${contract.contractId}/versions#snapshot-${snapshot.snapshotId}`}>
                Revision {snapshot.revision} · {snapshot.snapshotName}
              </Link>
              {snapshot.submittedByViewer && <span className="role-label"> · Submitted by you</span>}
            </li>)}</ul>
          </div>
        </li>)}
      </ul> : <p className="projects-empty">No contracts are awaiting your review.</p>}
  </IdentityShell>
}
