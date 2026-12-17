// SPDX-License-Identifier: AGPL-3.0-only
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { workspaceIdentity } from "@/app/_identity"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { SignOutButton } from "@/components/identity-forms"
import { contractLink } from "@/lib/contract-links"
import { checkDraftIntegrity, integrityRulesVersion } from "@/lib/draft-integrity"
import { readContractSnapshot } from "@/server/contract-snapshots"
import { readContract } from "@/server/contracts"
import { validUuid } from "@/server/organisations"

export default async function IntegrityPage({ params, searchParams }: {
  params: Promise<{ organisationId: string; projectId: string; contractId: string }>
  searchParams: Promise<{ snapshot?: string | string[] }>
}) {
  const { organisationId, projectId, contractId } = await params
  const { snapshot: snapshotId } = await searchParams
  if (typeof snapshotId !== "string" || ![organisationId, projectId, contractId, snapshotId].every(validUuid)) notFound()

  const identity = await workspaceIdentity()
  if (!identity) return <IdentityUnavailable />
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  const pool = identity.runtime.applicationPool
  const snapshot = await readContractSnapshot(pool, scope, snapshotId).catch(() => undefined)
  if (snapshot === undefined) return <IdentityUnavailable />
  if (!snapshot) notFound()
  const contract = await readContract(pool, scope, snapshot.revision).catch(() => undefined)
  if (contract === undefined) return <IdentityUnavailable />
  if (!contract?.canEdit) notFound()

  const contractHref = `/workspace/${organisationId}/projects/${projectId}/contracts/${contractId}`
  const { coveredClauses, findings } = checkDraftIntegrity(contract.draft)

  return <IdentityShell wide actions={<SignOutButton />}>
    <Link href={`${contractHref}/versions#snapshot-${snapshot.id}`} className="workspace-back">
      <ArrowLeft size={16} aria-hidden="true" /> Back to version history
    </Link>
    <header className="workspace-intro">
      <h1>Integrity check</h1>
      <p>{contract.title} · {snapshot.name} · Revision {snapshot.revision} · Rules version {integrityRulesVersion}</p>
    </header>
    <section className="workspace-projects" aria-labelledby="integrity-coverage-title">
      <h2 id="integrity-coverage-title">Coverage</h2>
      <p>{coveredClauses} {coveredClauses === 1 ? "clause" : "clauses"} checked for empty bodies and unresolved internal references.</p>
      <p className="projects-empty">Coverage gaps include schedule contents, structured fields and required template sections.</p>
    </section>
    <section className="workspace-projects" aria-labelledby="integrity-findings-title">
      <h2 id="integrity-findings-title">Findings</h2>
      {findings.length ? <ul className="organisation-list">
        {findings.map(finding => <li key={`${finding.clause}:${finding.kind}`} className="version-row">
          <div className="organisation-title">
            <strong>{finding.kind === "empty-clause" ? "Empty clause" :
              `${finding.count} unresolved internal ${finding.count === 1 ? "reference" : "references"}`}</strong>
            <span>{finding.heading}</span>
          </div>
          <Link href={contractLink(contractHref, { revision: contract.revision, clause: finding.clause })}
            aria-label={`Open ${finding.heading} in revision ${contract.revision}`}>Open clause</Link>
        </li>)}
      </ul> : <p className="projects-empty">All checked clauses contain content and all internal references resolve.</p>}
    </section>
  </IdentityShell>
}
