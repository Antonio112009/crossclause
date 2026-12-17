// SPDX-License-Identifier: AGPL-3.0-only
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { workspaceIdentity } from "@/app/_identity"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { SignOutButton } from "@/components/identity-forms"
import { buttonVariants } from "@/components/ui/button"
import { contractLink } from "@/lib/contract-links"
import { integrityCoverageGaps, integrityFindingLabel, integrityRulesVersion } from "@/lib/draft-integrity"
import { readSnapshotIntegrity } from "@/server/snapshot-integrity"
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
  const report = await readSnapshotIntegrity(identity.runtime.applicationPool, scope, snapshotId).catch(() => undefined)
  if (report === undefined) return <IdentityUnavailable />
  if (!report) notFound()
  const { contractHref, snapshot, title, governingLaw, reviewScope, coveredClauses, findings, starter } = report

  return <IdentityShell wide actions={<SignOutButton />}>
    <Link href={`${contractHref}/versions#snapshot-${snapshot.id}`} className="workspace-back">
      <ArrowLeft size={16} aria-hidden="true" /> Back to version history
    </Link>
    <header className="workspace-intro">
      <h1>Integrity check</h1>
      <p>{title} · {snapshot.name} · Revision {snapshot.revision} · Rules version {integrityRulesVersion}</p>
      <a href={contractHref + "/checks/report?snapshot=" + snapshot.id} download
        className={buttonVariants({ variant: "outline", className: "mt-3" })}>Download Markdown report</a>
    </header>
    <section className="workspace-projects" aria-labelledby="integrity-scope-title">
      <h2 id="integrity-scope-title">Review scope</h2>
      <p>Governing law · {governingLaw ?? "To be selected"}</p>
      <p>{reviewScope.checks} · Legal pack {reviewScope.legalPack.toLowerCase()}</p>
      <p className="projects-empty">{reviewScope.nextInput}</p>
    </section>
    <section className="workspace-projects" aria-labelledby="integrity-coverage-title">
      <h2 id="integrity-coverage-title">Coverage</h2>
      <p>{coveredClauses} {coveredClauses === 1 ? "clause" : "clauses"} checked for empty bodies and unresolved internal references.</p>
      {starter ? <p>Starter structure · {starter.title} · Version {starter.version}</p> :
        <p>Starter structure is unavailable for this snapshot.</p>}
      <p className="projects-empty">{integrityCoverageGaps}</p>
    </section>
    <section className="workspace-projects" aria-labelledby="integrity-findings-title">
      <h2 id="integrity-findings-title">Findings</h2>
      {findings.length || starter?.missing.length ? <ul className="organisation-list">
        {findings.map(finding => <li key={`${finding.clause}:${finding.kind}`} className="version-row">
          <div className="organisation-title">
            <strong>{integrityFindingLabel(finding)}</strong>
            <span>{finding.heading}</span>
          </div>
          <Link href={contractLink(contractHref, { revision: snapshot.revision, clause: finding.clause })}
            aria-label={`Open ${finding.heading} in revision ${snapshot.revision}`}>Open clause</Link>
        </li>)}
        {starter?.missing.map(heading => <li key={heading} className="version-row">
          <div className="organisation-title">
            <strong>Missing starter section</strong>
            <span>{heading}</span>
          </div>
          <Link href={contractLink(contractHref, { revision: snapshot.revision })}
            aria-label={`Open revision ${snapshot.revision} for missing section ${heading}`}>Open revision</Link>
        </li>)}
      </ul> : <p className="projects-empty">All checked clauses contain content and all internal references resolve.</p>}
    </section>
  </IdentityShell>
}
