// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft, ArrowRight, FileText } from "lucide-react"
import { SignOutButton } from "@/components/identity-forms"
import { ContractListLayout } from "@/components/contract-list-layout"
import { ContractCardThumbnail } from "@/components/contract-card-thumbnail"
import { ContractTagFilter } from "@/components/contract-tag-filter"
import { ContractTagLabels } from "@/components/contract-tag-labels"
import { listContractCardPreviews } from "@/server/contract-card-previews"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { DraftCreationForm } from "@/components/draft-creation-form"
import { buttonVariants } from "@/components/ui/button"
import { contractTagFilter } from "@/lib/contract-tags"
import { projectFoldersHref } from "@/lib/project-folders"
import { workspaceIdentity } from "@/app/_identity"
import { readOrganisation, validUuid } from "@/server/organisations"
import { readProject } from "@/server/projects"
import { contractTitleLimit, listContracts } from "@/server/contracts"
import { listFavouriteContractIds } from "@/server/contract-favourites"
import { listPinnedContractIds } from "@/server/contract-pins"
import { listContractTags } from "@/server/contract-tags"
import { addContract, updateContractFavourite, updateContractPin } from "./actions"
import { ContractShortcutForm } from "./contract-shortcut-form"

export default async function ProjectPage({ params, searchParams }: {
  params: Promise<{ organisationId: string; projectId: string }>
  searchParams: Promise<{ view?: string | string[]; tag?: string | string[] }>
}) {
  const identity = await workspaceIdentity()
  if (!identity) return <IdentityUnavailable />
  const { organisationId, projectId } = await params
  if (!validUuid(organisationId) || !validUuid(projectId)) notFound()

  const scope = { organisationId, actorId: identity.actor.id }
  const pool = identity.runtime.applicationPool
  const parent = await Promise.all([readProject(pool, scope, projectId), readOrganisation(pool, scope)]).catch(() => null)
  if (!parent) return <IdentityUnavailable />
  const [project, organisation] = parent
  if (!project || !organisation) notFound()
  const projectScope = { ...scope, projectId }
  const results = await Promise.all([
    listContracts(pool, projectScope), listFavouriteContractIds(pool, projectScope), listPinnedContractIds(pool, projectScope),
    listContractTags(pool, projectScope),
  ]).catch(() => null)
  if (!results) return <IdentityUnavailable />
  const [contracts, favouriteIds, pinnedIds, tags] = results
  const favourites = new Set(favouriteIds)
  const pinned = new Set(pinnedIds)
  const search = await searchParams
  const favouritesOnly = search.view === "favourites"
  const tagFilter = contractTagFilter(tags, search.tag)
  const visible = contracts.filter(contract => (!favouritesOnly || favourites.has(contract.id)) && tagFilter.matches(contract.id))
  const previews = visible.length ? await listContractCardPreviews(pool, projectScope, visible.map(contract => contract.id)).catch(() => null) : null
  const groups = [
    { title: "Shared pins", items: visible.filter(contract => pinned.has(contract.id)) },
    { title: "", items: visible.filter(contract => !pinned.has(contract.id)) },
  ]
  const projectHref = `/workspace/${organisationId}/projects/${projectId}`
  const canCreate = !project.archivedAt && (organisation.role === "owner" || organisation.role === "editor")

  function viewHref(favourites: boolean) {
    const query = new URLSearchParams()
    if (favourites) query.set("view", "favourites")
    if (tagFilter.selected) query.set("tag", tagFilter.selected)
    return query.size ? projectHref + "?" + query : projectHref
  }

  return <IdentityShell wide actions={<SignOutButton />}>
    <Link href={`/workspace/${organisationId}`} className="workspace-back">
      <ArrowLeft size={16} aria-hidden="true" /> {organisation.name}
    </Link>
    <header className="workspace-intro project-heading">
      <h1>{project.name}</h1>
      {project.archivedAt && <span className="role-label">Archived · Read only</span>}
      <div className="project-heading-actions">
        {canCreate && <Link className={buttonVariants()} href={projectHref + "/contracts/new"}>New contract</Link>}
        {!project.archivedAt && <Link className={buttonVariants({ variant: "outline" })}
          href={`/workspace/${organisationId}/search?project=${projectId}`}>Search project</Link>}
        <Link className={buttonVariants({ variant: "outline" })} href={projectHref + "/clients"}>Clients</Link>
        <Link className={buttonVariants({ variant: "outline" })} href={projectFoldersHref(projectHref)}>Folders</Link>
        {organisation.role === "owner" && <>
          <Link className={buttonVariants({ variant: "outline" })} href={projectHref + "/people"}>Manage access</Link>
          <Link className={buttonVariants({ variant: "outline" })} href={projectHref + "/settings"}>Project settings</Link>
        </>}
      </div>
    </header>
    <section className="workspace-projects" aria-labelledby="project-contracts-title">
      <h2 id="project-contracts-title">Contracts</h2>
      {canCreate && <div className="contract-create-actions">
        <DraftCreationForm action={addContract.bind(null, organisationId, projectId, randomUUID())}
          createLabel="Create blank draft" nameLimit={contractTitleLimit} />
        <Link className={buttonVariants({ variant: "outline" })} href={projectHref + "/templates"}>Browse starter templates</Link>
      </div>}
      <nav className="revision-navigation" aria-label="Contract list">
        <Link href={viewHref(false)} aria-current={favouritesOnly ? undefined : "page"}>All contracts</Link>
        <Link href={viewHref(true)} aria-current={favouritesOnly ? "page" : undefined}>Favourites</Link>
      </nav>
      <ContractTagFilter action={projectHref} choices={tagFilter.choices} selected={tagFilter.selected}
        context={favouritesOnly ? { name: "view", value: "favourites" } : undefined} />
      <ContractListLayout key={projectId} storageKey={`crossclause:contract-layout:${identity.actor.id}:${projectId}`}>
        {visible.length ? groups.filter(group => group.items.length > 0).map(group => <section key={group.title} className="contract-layout-group"
          aria-label={group.title || (favouritesOnly ? "Other favourites" : "Other contracts")}>
          {group.title && <h3>{group.title}</h3>}
          <ul className="organisation-list">
            {group.items.map(contract => <li key={contract.id} className="project-contract-entry">
              <Link href={`${projectHref}/contracts/${contract.id}`} className="organisation-link"
                aria-labelledby={`contract-title-${contract.id}`}
                aria-describedby={tags.has(contract.id) ? `contract-tags-${contract.id}` : undefined}>
                <span className="file-icon" aria-hidden="true"><FileText size={20} /></span>
                <span className="organisation-title">
                  <strong id={`contract-title-${contract.id}`}>{contract.title}</strong>
                  <ContractTagLabels id={`contract-tags-${contract.id}`} labels={tags.get(contract.id)} />
                </span>
                <ArrowRight className="project-contract-arrow" size={18} aria-hidden="true" />
                {previews?.has(contract.id) && <ContractCardThumbnail title={contract.title} excerpt={previews.get(contract.id) ?? null} />}
              </Link>
              <div className="project-contract-shortcuts">
                <ContractShortcutForm type="favourite" selected={favourites.has(contract.id)} title={contract.title}
                  action={updateContractFavourite.bind(null, organisationId, projectId, contract.id, !favourites.has(contract.id))} />
                {canCreate && <ContractShortcutForm type="pin" selected={pinned.has(contract.id)} title={contract.title}
                  action={updateContractPin.bind(null, organisationId, projectId, contract.id, !pinned.has(contract.id))} />}
              </div>
            </li>)}
          </ul>
        </section>) : <p className="projects-empty">{tagFilter.selected ? "No contracts match the selected tag." :
          favouritesOnly ? "No favourites in this project." : "No contracts yet."}</p>}
      </ContractListLayout>
    </section>
  </IdentityShell>
}
