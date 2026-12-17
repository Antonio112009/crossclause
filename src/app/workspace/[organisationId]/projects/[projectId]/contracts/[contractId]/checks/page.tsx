// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { workspaceIdentity } from "@/app/_identity"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { SignOutButton } from "@/components/identity-forms"
import { buttonVariants } from "@/components/ui/button"
import { contractLink } from "@/lib/contract-links"
import { findingCategories, findingSeverities, integrityCoverageGaps, integrityRulesVersion } from "@/lib/draft-integrity"
import { readSnapshotIntegrity } from "@/server/snapshot-integrity"
import { validUuid } from "@/server/organisations"
import { integrityDecisionOutcomes, type IntegrityDecision } from "@/lib/integrity-decisions"
import { saveFindingDecision } from "./actions"
import { FindingDecisionForm } from "./finding-decision-form"

const entryDate = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })

function ReviewDecision({ entry }: { entry: IntegrityDecision }) {
  return <>
    <p><strong>{integrityDecisionOutcomes[entry.outcome]}</strong> · {entry.author} ·{" "}
      <time dateTime={entry.recordedAt.toISOString()}>{entryDate.format(entry.recordedAt)} UTC</time></p>
    <p className="clause-note-body">{entry.reason}</p>
  </>
}

export default async function IntegrityPage({ params, searchParams }: {
  params: Promise<{ organisationId: string; projectId: string; contractId: string }>
  searchParams: Promise<{ snapshot?: string | string[]; type?: string | string[]; severity?: string | string[] }>
}) {
  const { organisationId, projectId, contractId } = await params
  const { snapshot: snapshotId, type, severity } = await searchParams
  if (typeof snapshotId !== "string" || ![organisationId, projectId, contractId, snapshotId].every(validUuid)) notFound()

  if ((type !== undefined && (typeof type !== "string" || (type && !Object.hasOwn(findingCategories, type)))) ||
    (severity !== undefined && (typeof severity !== "string" || (severity && !Object.hasOwn(findingSeverities, severity))))) notFound()
  const identity = await workspaceIdentity()
  if (!identity) return <IdentityUnavailable />
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  const report = await readSnapshotIntegrity(identity.runtime.applicationPool, scope, snapshotId).catch(() => undefined)
  if (report === undefined) return <IdentityUnavailable />
  if (!report) notFound()
  const { contractHref, snapshot, title, governingLaw, reviewScope, coveredClauses, findings, starter, decisions, canDecide } = report
  const visible = findings.filter(finding => (!type || finding.kind === type) && (!severity || finding.severity === severity))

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
      {findings.length > 0 && <form method="get" className="integrity-filters">
        <input type="hidden" name="snapshot" value={snapshot.id} />
        <div className="identity-input">
          <label htmlFor="integrity-type">Finding type</label>
          <select id="integrity-type" name="type" defaultValue={type ?? ""}>
            <option value="">All types</option>
            {Object.entries(findingCategories).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </div>
        <div className="identity-input">
          <label htmlFor="integrity-severity">Severity</label>
          <select id="integrity-severity" name="severity" defaultValue={severity ?? ""}>
            <option value="">All severities</option>
            {Object.entries(findingSeverities).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
          </select>
        </div>
        <button type="submit" className={buttonVariants({ variant: "outline" })}>Filter findings</button>
      </form>}
      {visible.length ? <ul className="organisation-list">
        {visible.map(finding => {
          const [current, ...earlier] = decisions.get(finding.id) ?? []
          return <li key={finding.id} id={"finding-" + finding.id} className="version-row">
            <div className="organisation-title">
              <strong>{finding.label}</strong>
              <span>{finding.heading}</span>
              <span className="integrity-finding-severity">{findingSeverities[finding.severity]}</span>
              <p>{finding.consequence}</p>
              <p>{finding.next}</p>
              {current && <ReviewDecision entry={current} />}
              {earlier.length > 0 && <details className="snapshot-signing-form">
                <summary>Earlier decisions</summary>
                <ol className="discussion-history">
                  {earlier.map(entry => <li key={entry.id}><ReviewDecision entry={entry} /></li>)}
                </ol>
              </details>}
              {canDecide && <FindingDecisionForm key={current?.id ?? finding.id} hasDecision={Boolean(current)}
                action={saveFindingDecision.bind(null, organisationId, projectId, contractId, snapshot.id, finding.id,
                  randomUUID(), current?.id ?? null)} />}
            </div>
            <Link href={contractLink(contractHref, { revision: snapshot.revision, clause: finding.clause })}
              aria-label={finding.clause ? `Open ${finding.heading} in revision ${snapshot.revision}` :
                `Open revision ${snapshot.revision} for missing section ${finding.heading}`}>
              {finding.clause ? "Open clause" : "Open revision"}
            </Link>
          </li>
        })}
      </ul> : <p className="projects-empty">{findings.length
        ? "No findings match these filters."
        : "All checked clauses contain content and all internal references resolve."}</p>}
    </section>
  </IdentityShell>
}
