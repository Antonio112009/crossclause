// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import { ArrowLeft, ArrowRight, Folder } from "lucide-react"
import Link from "next/link"
import { notFound } from "next/navigation"
import { workspaceIdentity } from "@/app/_identity"
import { SignOutButton } from "@/components/identity-forms"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { NameForm } from "@/components/name-form"
import { projectFoldersHref } from "@/lib/project-folders"
import { readOrganisation, validUuid } from "@/server/organisations"
import { browseProjectFolders } from "@/server/project-folders"
import { projectNameLimit, readProject } from "@/server/projects"
import { addProjectFolder, updateProjectFolderName } from "../actions"

export default async function ProjectFoldersPage({ params, searchParams }: {
  params: Promise<{ organisationId: string; projectId: string }>
  searchParams: Promise<{ folder?: string | string[] }>
}) {
  const identity = await workspaceIdentity()
  if (!identity) return <IdentityUnavailable />
  const { organisationId, projectId } = await params
  const { folder } = await searchParams
  if (![organisationId, projectId].every(validUuid) || (folder !== undefined && (typeof folder !== "string" || !validUuid(folder)))) notFound()

  const pool = identity.runtime.applicationPool
  const scope = { organisationId, projectId, actorId: identity.actor.id }
  const access = await Promise.all([readProject(pool, scope, projectId), readOrganisation(pool, scope)]).catch(() => undefined)
  if (!access) return <IdentityUnavailable />
  const [project, organisation] = access
  if (!project || !organisation) notFound()

  const result = await browseProjectFolders(pool, scope, folder ?? null).catch(() => undefined)
  if (result === undefined) return <IdentityUnavailable />
  if (!result) notFound()
  const { path, folders } = result
  const current = path.at(-1)
  const projectHref = "/workspace/" + organisationId + "/projects/" + projectId
  const canEdit = organisation.role === "owner" || organisation.role === "editor"

  return <IdentityShell wide actions={<SignOutButton />}>
    <Link href={projectHref} className="workspace-back">
      <ArrowLeft size={16} aria-hidden="true" /> {project.name}
    </Link>
    <header className="workspace-intro"><h1>{current?.name ?? "Project folders"}</h1></header>
    {current && <nav className="revision-navigation" aria-label="Folder path">
      <Link href={projectFoldersHref(projectHref)}>Folders</Link>
      {path.slice(0, -1).map(ancestor => <Link key={ancestor.id} href={projectFoldersHref(projectHref, ancestor.id)}>
        {ancestor.name}
      </Link>)}
      <span aria-current="location">{current.name}</span>
    </nav>}
    <section className="workspace-projects" aria-labelledby="child-folders-title">
      <h2 id="child-folders-title">Folders</h2>
      {canEdit && <NameForm
        action={addProjectFolder.bind(null, organisationId, projectId, current?.id ?? null, randomUUID())}
        label="New folder name" nameLimit={projectNameLimit} createLabel="Create folder" />}
      {folders.length ? <ul className="organisation-list">
        {folders.map(child => <li key={child.id}>
          <Link className="organisation-link" href={projectFoldersHref(projectHref, child.id)}>
            <span className="file-icon" aria-hidden="true"><Folder size={20} /></span>
            <span className="organisation-title"><strong>{child.name}</strong></span>
            <ArrowRight size={18} aria-hidden="true" />
          </Link>
        </li>)}
      </ul> : <p className="projects-empty">No folders here.</p>}
    </section>
    {canEdit && current && <section className="workspace-projects" aria-labelledby="folder-rename-title">
      <h2 id="folder-rename-title">Rename folder</h2>
      <NameForm key={current.version} label="Folder name" nameLimit={projectNameLimit}
        initialName={current.name} createLabel="Save name" pendingLabel="Saving…"
        action={updateProjectFolderName.bind(null, organisationId, projectId, current.id, current.version)} />
    </section>}
  </IdentityShell>
}
