// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { workspaceIdentity } from "@/app/_identity"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { SignOutButton } from "@/components/identity-forms"
import { NameForm } from "@/components/name-form"
import { validUuid } from "@/server/organisations"
import { projectNameLimit, readProjectInventory, readProjectSettings } from "@/server/projects"
import { holdReasonLimit, listProjectHolds } from "@/server/project-holds"
import { savePreservationHold, saveProjectArchive, saveProjectName } from "../actions"
import { ProjectArchiveForm } from "./archive-form"
import { ProjectHoldForm } from "./hold-form"

const utcDate = new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "UTC" })

export default async function ProjectSettingsPage({ params }: { params: Promise<{ organisationId: string; projectId: string }> }) {
  const { organisationId, projectId } = await params
  const identity = await workspaceIdentity(organisationId)
  if (!identity) return <IdentityUnavailable />
  if (!validUuid(organisationId) || !validUuid(projectId)) notFound()
  const scope = { organisationId, projectId, actorId: identity.actor.id }
  const pool = identity.runtime.applicationPool
  const settings = await readProjectSettings(pool, scope).catch(() => undefined)
  if (settings === undefined) return <IdentityUnavailable />
  if (!settings) notFound()
  const [inventory, holds] = await Promise.all([
    readProjectInventory(pool, scope).catch(() => undefined),
    listProjectHolds(pool, scope).catch(() => undefined),
  ])
  const currentHold = holds?.[0]
  if (inventory === null) notFound()
  const categories = [
    ["Contracts", inventory?.contracts], ["Saved revisions", inventory?.revisions],
    ["Named snapshots", inventory?.snapshots], ["Internal notes", inventory?.notes],
    ["Stored integrity runs", inventory?.checks],
  ]

  return <IdentityShell wide actions={<SignOutButton />}>
    <Link href={`/workspace/${organisationId}/projects/${projectId}`} className="workspace-back">
      <ArrowLeft size={16} aria-hidden="true" /> Back to {settings.name}
    </Link>
    <header className="workspace-intro"><h1>Project settings</h1></header>
    {!settings.archivedAt && <NameForm label="Project name" initialName={settings.name} nameLimit={projectNameLimit}
      createLabel="Save name" pendingLabel="Saving…"
      action={saveProjectName.bind(null, organisationId, projectId, settings.version)} />}
    <section className="workspace-projects" aria-labelledby="project-archive-title">
      <h2 id="project-archive-title">Project archive</h2>
      <p role="status">{settings.archivedAt ? "Archived · Read only" : "Active"}</p>
      <ProjectArchiveForm key={settings.version} archived={Boolean(settings.archivedAt)}
        action={saveProjectArchive.bind(null, organisationId, projectId, settings.version, !settings.archivedAt)} />
    </section>
    <section className="workspace-projects" aria-labelledby="project-inventory-title">
      <h2 id="project-inventory-title">Data held in this project</h2>
      {inventory ? <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {categories.map(([label, count]) => <div key={label}>
          <dt className="text-sm text-muted-foreground">{label}</dt>
          <dd className="text-lg font-semibold tabular-nums">{count}</dd>
        </div>)}
      </dl> : <p role="status">The project inventory is unavailable. Reopen settings to try again.</p>}
    </section>
    <section className="workspace-projects" aria-labelledby="project-hold-title">
      <h2 id="project-hold-title">Preservation hold</h2>
      {holds ? <>
        <p role="status">{currentHold?.active ? "Hold active" : "No active hold"}</p>
        <ProjectHoldForm key={currentHold?.version ?? 0} active={Boolean(currentHold?.active)} reasonLimit={holdReasonLimit}
          action={savePreservationHold.bind(null, organisationId, projectId, currentHold?.version ?? 0, randomUUID(), !currentHold?.active)} />
        {holds.length > 0 && <ol className="organisation-list" aria-label="Hold history">
          {holds.map(event => <li key={event.version} className="version-row">
            <div className="organisation-title">
              <strong>{event.active ? "Hold placed" : "Hold released"}</strong>
              <span>{event.author} · <time dateTime={event.recordedAt.toISOString()}>{utcDate.format(event.recordedAt)} UTC</time></span>
              <p className="whitespace-pre-wrap">{event.reason}</p>
            </div>
          </li>)}
        </ol>}
      </> : <p role="status">The hold history is unavailable. Reopen settings to try again.</p>}
    </section>
  </IdentityShell>
}
