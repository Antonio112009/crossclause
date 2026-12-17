// SPDX-License-Identifier: AGPL-3.0-only
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft } from "lucide-react"
import { workspaceIdentity } from "@/app/_identity"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { SignOutButton } from "@/components/identity-forms"
import { NameForm } from "@/components/name-form"
import { validUuid } from "@/server/organisations"
import { projectNameLimit, readProjectSettings } from "@/server/projects"
import { saveProjectArchive, saveProjectName } from "../actions"
import { ProjectArchiveForm } from "./archive-form"

export default async function ProjectSettingsPage({ params }: { params: Promise<{ organisationId: string; projectId: string }> }) {
  const identity = await workspaceIdentity()
  if (!identity) return <IdentityUnavailable />
  const { organisationId, projectId } = await params
  if (!validUuid(organisationId) || !validUuid(projectId)) notFound()
  const settings = await readProjectSettings(identity.runtime.applicationPool, {
    organisationId, projectId, actorId: identity.actor.id,
  }).catch(() => undefined)
  if (settings === undefined) return <IdentityUnavailable />
  if (!settings) notFound()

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
  </IdentityShell>
}
