// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import Link from "next/link"
import { notFound } from "next/navigation"
import { ArrowLeft, ArrowRight, FileText } from "lucide-react"
import { SignOutButton } from "@/components/identity-forms"
import { ContractListLayout } from "@/components/contract-list-layout"
import { IdentityShell, IdentityUnavailable } from "@/components/identity-shell"
import { DraftCreationForm } from "@/components/draft-creation-form"
import { buttonVariants } from "@/components/ui/button"
import { projectFoldersHref } from "@/lib/project-folders"
import { workspaceIdentity } from "@/app/_identity"
import { readOrganisation, validUuid } from "@/server/organisations"
import { readProject } from "@/server/projects"
import { contractTitleLimit, listContracts } from "@/server/contracts"
import { listFavouriteContractIds } from "@/server/contract-favourites"
import { addContract, updateContractFavourite } from "./actions"
import { FavouriteContractForm } from "./favourite-contract-form"

export default async function ProjectPage({ params, searchParams }: {
  params: Promise<{ organisationId: string; projectId: string }>
  searchParams: Promise<{ view?: string | string[] }>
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
  const results = await Promise.all([listContracts(pool, projectScope), listFavouriteContractIds(pool, projectScope)]).catch(() => null)
  if (!results) return <IdentityUnavailable />
  const [contracts, favouriteIds] = results
  const favourites = new Set(favouriteIds)
  const favouritesOnly = (await searchParams).view === "favourites"
  const visible = favouritesOnly ? contracts.filter(contract => favourites.has(contract.id)) : contracts
  const projectHref = `/workspace/${organisationId}/projects/${projectId}`
  const canCreate = organisation.role === "owner" || organisation.role === "editor"

  return <IdentityShell wide actions={<SignOutButton />}>
    <Link href={`/workspace/${organisationId}`} className="workspace-back">
      <ArrowLeft size={16} aria-hidden="true" /> {organisation.name}
    </Link>
    <header className="workspace-intro project-heading">
      <h1>{project.name}</h1>
      <div className="project-heading-actions">
        {canCreate && <Link className={buttonVariants()} href={projectHref + "/contracts/new"}>New contract</Link>}
        <Link className={buttonVariants({ variant: "outline" })}
          href={`/workspace/${organisationId}/search?project=${projectId}`}>Search project</Link>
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
        <Link href={projectHref} aria-current={favouritesOnly ? undefined : "page"}>All contracts</Link>
        <Link href={projectHref + "?view=favourites"} aria-current={favouritesOnly ? "page" : undefined}>Favourites</Link>
      </nav>
      <ContractListLayout key={projectId} storageKey={`crossclause:contract-layout:${identity.actor.id}:${projectId}`}>
        {visible.length ? <ul className="organisation-list">
          {visible.map(contract => <li key={contract.id} className="project-contract-entry">
            <Link href={`${projectHref}/contracts/${contract.id}`} className="organisation-link">
              <span className="file-icon" aria-hidden="true"><FileText size={20} /></span>
              <span className="organisation-title"><strong>{contract.title}</strong></span>
              <ArrowRight size={18} aria-hidden="true" />
            </Link>
            <FavouriteContractForm favourite={favourites.has(contract.id)} title={contract.title}
              action={updateContractFavourite.bind(null, organisationId, projectId, contract.id, !favourites.has(contract.id))} />
          </li>)}
        </ul> : <p className="projects-empty">{favouritesOnly ? "No favourites in this project." : "No contracts yet."}</p>}
      </ContractListLayout>
    </section>
  </IdentityShell>
}
