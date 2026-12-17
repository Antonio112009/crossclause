// SPDX-License-Identifier: AGPL-3.0-only
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { workspaceIdentity } from "@/app/_identity"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { SignOutButton } from "@/components/identity-forms"
import { NameForm } from "@/components/name-form"
import { validUuid } from "@/server/organisations"
import { projectNameLimit, readProjectInventory, readProjectSettings } from "@/server/projects"
import { saveProjectArchive, saveProjectName } from "../actions"
import { ProjectArchiveForm } from "./archive-form"

export default async function ProjectSettingsPage({ params }: { params: Promise<{ organisationId: string; projectId: string }> }) {
  const identity = await workspaceIdentity()
  if (!identity) return <IdentityUnavailable />
  const { organisationId, projectId } = await params
  if (!validUuid(organisationId) || !validUuid(projectId)) notFound()
  const scope = { organisationId, projectId, actorId: identity.actor.id }
  const pool = identity.runtime.applicationPool
  const settings = await readProjectSettings(pool, scope).catch(() => undefined)
  if (settings === undefined) return <IdentityUnavailable />
  if (!settings) notFound()
  const inventory = await readProjectInventory(pool, scope).catch(() => undefined)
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
  </IdentityShell>
}
