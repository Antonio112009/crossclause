// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import { ArrowLeft, ArrowRight, Folder } from "lucide-react"
import Link from "next/link"
import { notFound } from "next/navigation"
import { workspaceIdentity } from "@/app/_identity"
import { SignOutButton } from "@/components/identity-forms"
import { ContractListLayout } from "@/components/contract-list-layout"
import { ContractCardThumbnail } from "@/components/contract-card-thumbnail"
import { ContractTagFilter } from "@/components/contract-tag-filter"
import { ContractTagLabels } from "@/components/contract-tag-labels"
import { listContractCardPreviews } from "@/server/contract-card-previews"
import { listContractTags } from "@/server/contract-tags"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { NameForm } from "@/components/name-form"
import { contractTagFilter } from "@/lib/contract-tags"
import { projectFoldersHref } from "@/lib/project-folders"
import { readOrganisation, validUuid } from "@/server/organisations"
import { browseProjectFolders, listFolderContracts, listFolderDestinations } from "@/server/project-folders"
import { projectNameLimit, readProject } from "@/server/projects"
import { addProjectFolder, moveProjectContract, updateProjectFolderName } from "../actions"
import { ContractDragHandle, FolderDragProvider, FolderDropLink } from "./folder-drag"
import { MoveContractForm } from "./move-contract-form"

export default async function ProjectFoldersPage({ params, searchParams }: {
  params: Promise<{ organisationId: string; projectId: string }>
  searchParams: Promise<{ folder?: string | string[]; tag?: string | string[] }>
}) {
  const { organisationId, projectId } = await params
  const identity = await workspaceIdentity(organisationId)
  if (!identity) return <IdentityUnavailable />
  const { folder, tag } = await searchParams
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
  const canEdit = !project.archivedAt && (organisation.role === "owner" || organisation.role === "editor")
  const content = await Promise.all([
    listFolderContracts(pool, scope, current?.id ?? null),
    canEdit ? listFolderDestinations(pool, scope) : [],
    listContractTags(pool, scope),
  ]).catch(() => undefined)
  if (!content) return <IdentityUnavailable />
  const [folderContracts, paths, tags] = content
  const tagFilter = contractTagFilter(tags, tag)
  const contracts = folderContracts.filter(contract => tagFilter.matches(contract.id))
  const previews = contracts.length ? await listContractCardPreviews(pool, scope, contracts.map(contract => contract.id)).catch(() => null) : null
  const destinations = [
    { id: "root", path: "Project root" },
    ...paths.map(option => ({ id: option.id, path: ["Project root", ...option.path].join(" / ") })),
  ].filter(option => option.id !== (current?.id ?? "root"))

  return <IdentityShell wide actions={<SignOutButton />}><FolderDragProvider>
    <Link href={projectHref} className="workspace-back">
      <ArrowLeft size={16} aria-hidden="true" /> {project.name}
    </Link>
    <header className="workspace-intro"><h1>{current?.name ?? "Project folders"}</h1></header>
    {current && <nav className="revision-navigation" aria-label="Folder path">
      <FolderDropLink folder="root" canMove={canEdit} href={projectFoldersHref(projectHref)}>Folders</FolderDropLink>
      {path.slice(0, -1).map(ancestor => <FolderDropLink key={ancestor.id} folder={ancestor.id} canMove={canEdit}
        href={projectFoldersHref(projectHref, ancestor.id)}>{ancestor.name}</FolderDropLink>)}
      <span aria-current="location">{current.name}</span>
    </nav>}
    <section className="workspace-projects" aria-labelledby="child-folders-title">
      <h2 id="child-folders-title">Folders</h2>
      {canEdit && <NameForm
        action={addProjectFolder.bind(null, organisationId, projectId, current?.id ?? null, randomUUID())}
        label="New folder name" nameLimit={projectNameLimit} createLabel="Create folder" />}
      {folders.length ? <ul className="organisation-list">
        {folders.map(child => <li key={child.id}>
          <FolderDropLink folder={child.id} canMove={canEdit} className="organisation-link" href={projectFoldersHref(projectHref, child.id)}>
            <span className="file-icon" aria-hidden="true"><Folder size={20} /></span>
            <span className="organisation-title"><strong>{child.name}</strong></span>
            <ArrowRight size={18} aria-hidden="true" />
          </FolderDropLink>
        </li>)}
      </ul> : <p className="projects-empty">No folders here.</p>}
    </section>
    <section className="workspace-projects" aria-labelledby="folder-contracts-title">
      <h2 id="folder-contracts-title">Contracts</h2>
      <ContractTagFilter action={projectFoldersHref(projectHref)} choices={tagFilter.choices} selected={tagFilter.selected}
        context={current ? { name: "folder", value: current.id } : undefined} />
      <ContractListLayout key={projectId} storageKey={`crossclause:contract-layout:${identity.actor.id}:${projectId}`}>
        {contracts.length ? <ul className="organisation-list">
          {contracts.map(contract => <li key={contract.id} className="version-row">
            <div className="folder-contract-title">
              {canEdit && destinations.length > 0 && <ContractDragHandle contract={contract.id} />}
              <Link className="folder-contract-link" href={projectHref + "/contracts/" + contract.id}
                aria-labelledby={`contract-title-${contract.id}`}
                aria-describedby={tags.has(contract.id) ? `contract-tags-${contract.id}` : undefined}>
                <span>
                  <span id={`contract-title-${contract.id}`}>{contract.title}</span>
                  <ContractTagLabels id={`contract-tags-${contract.id}`} labels={tags.get(contract.id)} />
                </span>
                {previews?.has(contract.id) && <ContractCardThumbnail title={contract.title} excerpt={previews.get(contract.id) ?? null} />}
              </Link>
            </div>
            {canEdit && destinations.length > 0 && <MoveContractForm contract={contract.id} destinations={destinations}
              action={moveProjectContract.bind(null, organisationId, projectId, contract.id, contract.folderVersion)} />}
          </li>)}
        </ul> : <p className="projects-empty">{tagFilter.selected ? "No contracts match the selected tag in this folder." :
          "No contracts in this folder."}</p>}
      </ContractListLayout>
    </section>
    {canEdit && current && <section className="workspace-projects" aria-labelledby="folder-rename-title">
      <h2 id="folder-rename-title">Rename folder</h2>
      <NameForm key={current.version} label="Folder name" nameLimit={projectNameLimit}
        initialName={current.name} createLabel="Save name" pendingLabel="Saving…"
        action={updateProjectFolderName.bind(null, organisationId, projectId, current.id, current.version)} />
    </section>}
  </FolderDragProvider></IdentityShell>
}
