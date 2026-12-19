// SPDX-License-Identifier: AGPL-3.0-only
import { Paperclip as PageIcon } from "lucide-react"
import { randomUUID } from "node:crypto"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { workspaceIdentity } from "@/app/_identity"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { SignOutButton } from "@/components/identity-forms"
import { contractLink } from "@/lib/contract-links"
import { validUuid } from "@/server/organisations"
import { readSnapshotScheduleRegister, type ScheduleDependency } from "@/server/snapshot-schedules"
import { changeSnapshotSchedule } from "../../actions"
import { ScheduleForm } from "./schedule-form"

function IndirectLinks({ items, projectHref, id, heading }: {
  items: ScheduleDependency[]; projectHref: string; id: string; heading: string
}) {
  if (!items.length) return null
  return <section className="workspace-projects" aria-labelledby={id}>
    <h2 id={id}>{heading}</h2>
    <ul className="organisation-list">
      {items.map(({ item, via }) => <li key={`${item.contractId}:${item.snapshotId}`} className="version-row">
        <div className="organisation-title">
          <strong>{item.title}</strong>
          <span>{item.name} · Revision {item.revision}</span>
          <span>Via {via.map(snapshot => `${snapshot.title} · ${snapshot.name} · Revision ${snapshot.revision}`).join(" → ")}</span>
        </div>
        <Link prefetch={false} href={contractLink(`${projectHref}/contracts/${item.contractId}`, { revision: item.revision })}
          aria-label={`Open ${item.title}, revision ${item.revision}`}>Open revision</Link>
      </li>)}
    </ul>
  </section>
}

export default async function ScheduleRegisterPage({ params }: {
  params: Promise<{ organisationId: string; projectId: string; contractId: string; snapshotId: string }>
}) {
  const { organisationId, projectId, contractId, snapshotId } = await params
  if (![organisationId, projectId, contractId, snapshotId].every(validUuid)) notFound()
  const projectHref = `/workspace/${organisationId}/projects/${projectId}`
  const versionsHref = `${projectHref}/contracts/${contractId}/versions`
  const identity = await workspaceIdentity(organisationId, `${versionsHref}/${snapshotId}/schedules`)
  if (!identity) return <IdentityUnavailable />
  const register = await readSnapshotScheduleRegister(identity.runtime.applicationPool,
    { organisationId, projectId, contractId, snapshotId, actorId: identity.actor.id }).catch(() => undefined)
  if (register === undefined) return <IdentityUnavailable />
  if (!register) notFound()
  const { agreement, links, candidates, usedBy, indirectSchedules, indirectAgreements } = register

  return <IdentityShell wide actions={<SignOutButton />}>
    <Link href={`${versionsHref}#snapshot-${snapshotId}`} className="workspace-back">
      <ArrowLeft size={16} aria-hidden="true" /> Back to version history
    </Link>
    <header className="workspace-intro"><h1><PageIcon aria-hidden="true" className="page-icon" />Linked schedules</h1>
      <p>{agreement.title} · {agreement.name} · Revision {agreement.revision}</p>
    </header>
    <section className="workspace-projects" aria-labelledby="linked-schedules-title">
      <h2 id="linked-schedules-title">Schedules for this snapshot</h2>
      {links.length ? <ul className="organisation-list">
        {links.map(item => <li key={item.linkId} className="version-row">
          <div className="organisation-title">
            <strong>{item.title}</strong>
            <span>{item.name} · Revision {item.revision}</span>
            {item.headRevision > item.revision && <span>Newer working revision {item.headRevision}</span>}
          </div>
          <div className="version-actions">
            <Link href={contractLink(`${projectHref}/contracts/${item.contractId}`, { revision: item.revision })}
              aria-label={`Open ${item.title}, revision ${item.revision}`}>Open schedule</Link>
            {agreement.canEdit && <ScheduleForm label="Remove schedule"
              action={changeSnapshotSchedule.bind(null, organisationId, projectId, contractId, snapshotId, "unlink", item.linkId)} />}
          </div>
        </li>)}
      </ul> : <p className="projects-empty">No schedules linked to this snapshot.</p>}
      {agreement.canEdit && (candidates.length ? <ScheduleForm label="Link schedule"
        action={changeSnapshotSchedule.bind(null, organisationId, projectId, contractId, snapshotId, "link", randomUUID())}>
        <div className="identity-input">
          <label htmlFor="schedule-snapshot">Schedule snapshot</label>
          <select id="schedule-snapshot" name="schedule" required defaultValue="">
            <option value="">Choose a named snapshot</option>
            {candidates.map(item => <option key={`${item.contractId}:${item.snapshotId}`} value={`${item.contractId}:${item.snapshotId}`}>
              {item.title} · {item.name} · Revision {item.revision}
            </option>)}
          </select>
        </div>
      </ScheduleForm> : <p className="projects-empty">No other named snapshots are available in this project.</p>)}
    </section>
    <IndirectLinks items={indirectSchedules} projectHref={projectHref} id="indirect-schedules-title" heading="Indirect schedules" />
    <section className="workspace-projects" aria-labelledby="agreements-using-schedule-title">
      <h2 id="agreements-using-schedule-title">Agreements using this snapshot</h2>
      {usedBy.length ? <ul className="organisation-list">
        {usedBy.map(item => <li key={`${item.contractId}:${item.snapshotId}`} className="version-row">
          <div className="organisation-title">
            <strong>{item.title}</strong>
            <span>{item.name} · Revision {item.revision}</span>
            {item.headRevision > item.revision && <span>Newer working revision {item.headRevision}</span>}
          </div>
          <Link href={contractLink(`${projectHref}/contracts/${item.contractId}`, { revision: item.revision })}
            aria-label={`Open ${item.title}, revision ${item.revision}`}>Open agreement</Link>
        </li>)}
      </ul> : <p className="projects-empty">No agreements link to this snapshot.</p>}
    </section>
    <IndirectLinks items={indirectAgreements} projectHref={projectHref} id="indirect-agreements-title" heading="Indirect agreements" />
  </IdentityShell>
}
