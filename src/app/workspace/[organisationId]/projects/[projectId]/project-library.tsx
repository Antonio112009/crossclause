// SPDX-License-Identifier: AGPL-3.0-only
import { ProjectNavigation } from "@/components/project-navigation"
import { createHash, randomUUID } from "node:crypto"
import Link from "next/link"
import { notFound } from "next/navigation"
import { getLocale, getTranslations } from "next-intl/server"
import { ArrowLeft, FileText, Folder, FolderPlus, Plus, Star, LayoutTemplate } from "lucide-react"
import { SignOutButton } from "@/components/identity-forms"
import { ContractListLayout } from "@/components/contract-list-layout"
import { ContractCardThumbnail } from "@/components/contract-card-thumbnail"
import { ContractTagFilter } from "@/components/contract-tag-filter"
import { ContractTagLabels } from "@/components/contract-tag-labels"
import { listContractCardPreviews } from "@/server/contract-card-previews"
import { WorkspaceFrame } from "@/components/workspace-frame"
import { IdentityUnavailable } from "@/components/identity-shell"
import { DraftCreationForm } from "@/components/draft-creation-form"
import { buttonVariants } from "@/components/ui/button"
import { contractTagFilter } from "@/lib/contract-tags"
import { projectFoldersHref } from "@/lib/project-folders"
import { findStarterTemplate } from "@/lib/starter-templates"
import { workspaceIdentity } from "@/app/_identity"
import { readOrganisation, validUuid } from "@/server/organisations"
import { projectNameLimit, readProject } from "@/server/projects"
import { contractReviewStatuses, contractTitleLimit, listProjectContractEntries } from "@/server/contracts"
import { listFavouriteContractIds } from "@/server/contract-favourites"
import { listPinnedContractIds } from "@/server/contract-pins"
import { listContractTags } from "@/server/contract-tags"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { browseProjectFolders, listFolderDestinations } from "@/server/project-folders"
import { NameForm } from "@/components/name-form"
import { ContractDragHandle, FolderDragProvider, FolderDropLink } from "./folders/folder-drag"
import { MoveContractForm } from "./folders/move-contract-form"
import { addProjectFolder, moveProjectContract, updateProjectFolderName, addContract, updateContractFavourite, updateContractPin } from "./actions"
import { ContractShortcutForm } from "./contract-shortcut-form"

function privateFacetId(projectId: string, category: "party" | "transaction", name: string) {
  return createHash("sha256").update(projectId).update("|").update(category).update("|")
    .update(name.normalize("NFC").toLowerCase()).digest("base64url").slice(0, 22)
}

function ProjectListFacet({ name, label, all, choices, selected }: {
  name: "type" | "party"
  label: string
  all: string
  choices: [string, string][]
  selected: string | undefined
}) {
  if (choices.length === 0) return null
  const id = "contract-" + name + "-filter"
  return <div className="identity-input contract-project-facet">
    <label htmlFor={id}>{label}</label>
    <select id={id} name={name} defaultValue={selected ?? ""}>
      <option value="">{all}</option>
      {choices.map(([value, name]) => <option value={value} key={value}>{name}</option>)}
    </select>
  </div>
}

export type LibraryProps = {
  params: Promise<{ organisationId: string; projectId: string }>
  searchParams: Promise<{ folder?: string | string[]; view?: string | string[]; tag?: string | string[]; review?: string | string[]; type?: string | string[]; party?: string | string[] }>
}

export async function ProjectLibrary({ params, searchParams, inFolder = false }: LibraryProps & { inFolder?: boolean }) {
  const { organisationId, projectId } = await params
  const identity = await workspaceIdentity(organisationId)
  if (!identity) return <IdentityUnavailable />
  if (!validUuid(organisationId) || !validUuid(projectId)) notFound()

  const scope = { organisationId, actorId: identity.actor.id }
  const pool = identity.runtime.applicationPool
  const parent = await Promise.all([readProject(pool, scope, projectId), readOrganisation(pool, scope)]).catch(() => null)
  if (!parent) return <IdentityUnavailable />
  const [project, organisation] = parent
  const [locale, t, home] = await Promise.all([getLocale(), getTranslations("project"), getTranslations("home")])
  if (!project || !organisation) notFound()
  const projectScope = { ...scope, projectId }
  const search = await searchParams
  const folder = inFolder ? search.folder : undefined
  if (folder !== undefined && (typeof folder !== "string" || !validUuid(folder))) notFound()
  const currentId = folder?.toLowerCase()
  const results = await Promise.all([
    listProjectContractEntries(pool, projectScope, inFolder ? currentId ?? null : undefined), listFavouriteContractIds(pool, projectScope), listPinnedContractIds(pool, projectScope),
    listContractTags(pool, projectScope),
    listFolderDestinations(pool, projectScope),
    currentId ? browseProjectFolders(pool, projectScope, currentId) : { path: [] },
  ]).catch(() => null)
  if (!results) return <IdentityUnavailable />
  const [contracts, favouriteIds, pinnedIds, tags, paths, location] = results
  if (!location) notFound()
  const current = location.path.at(-1)
  const destination = [project.name, ...location.path.map(item => item.name)].join(" / ")
  const folderNames = new Map(paths.map(entry => [entry.id, entry.path.join(" / ")]))
  const destinations = [
    { id: "root", path: t("root") },
    ...paths.map(entry => ({ id: entry.id, path: [t("root"), ...entry.path].join(" / ") })),
  ]
  const favourites = new Set(favouriteIds)
  const pinned = new Set(pinnedIds)
  const favouritesOnly = search.view === "favourites"
  const tagFilter = contractTagFilter(tags, search.tag)
  const canSeeReview = organisation.role !== "reader"
  const reviewFilter = canSeeReview ? contractReviewStatuses.find(status => status === search.review) : undefined
  const types = new Map<string, string>()
  const parties = new Map<string, string>()
  const classified = contracts.map(contract => {
    const starter = findStarterTemplate(contract.starterId)
    let type = "unclassified"
    let typeName = t("unclassifiedType")
    if (contract.transactionType) {
      type = privateFacetId(projectId, "transaction", contract.transactionType)
      typeName = contract.transactionType
    } else if (starter) {
      type = starter.id
      typeName = starter.title
    } else if (contract.fromProjectTemplate) {
      type = "project-template"
      typeName = t("projectTemplateType")
    }
    if (!types.has(type)) types.set(type, typeName)
    const partyIds = contract.partyNames.map(name => {
      const key = privateFacetId(projectId, "party", name)
      if (!parties.has(key)) parties.set(key, name)
      return key
    })
    return { ...contract, type, partyIds }
  })
  const contractType = typeof search.type === "string" && types.has(search.type) ? search.type : undefined
  const recordedParty = typeof search.party === "string" && parties.has(search.party) ? search.party : undefined
  const visible = classified.filter(contract => (!favouritesOnly || favourites.has(contract.id)) &&
    tagFilter.matches(contract.id) && (!reviewFilter || contract.reviewStatus === reviewFilter) &&
    (!contractType || contract.type === contractType) && (!recordedParty || contract.partyIds.includes(recordedParty)))
  const collator = new Intl.Collator(locale)
  const sortedFacets = (values: Map<string, string>) => [...values].sort((first, second) => collator.compare(first[1], second[1]))
  const previews = visible.length ? await listContractCardPreviews(pool, projectScope, visible.map(contract => contract.id)).catch(() => null) : null
  const groups = [
    { title: t("sharedPins"), items: visible.filter(contract => pinned.has(contract.id)) },
    { title: "", items: visible.filter(contract => !pinned.has(contract.id)) },
  ]
  const projectHref = `/workspace/${organisationId}/projects/${projectId}`
  const canCreate = !project.archivedAt && (organisation.role === "owner" || organisation.role === "editor")

  function viewHref(favourites: boolean) {
    const query = new URLSearchParams()
    if (current) query.set("folder", current.id)
    if (favourites) query.set("view", "favourites")
    if (tagFilter.selected) query.set("tag", tagFilter.selected)
    if (reviewFilter) query.set("review", reviewFilter)
    if (contractType) query.set("type", contractType)
    if (recordedParty) query.set("party", recordedParty)
    const base = inFolder ? projectFoldersHref(projectHref) : projectHref
    return query.size ? base + "?" + query : base
  }

  return <FolderDragProvider><WorkspaceFrame language={locale} label={home("navigation")}
    railKey={`crossclause:library-width:${identity.actor.id}`}
    actions={<SignOutButton label={home("signOut")} failureLabel={home("signOutFailed")} />}
    parent={<Link href={inFolder ? projectHref : `/workspace/${organisationId}`} className="workspace-back">
      <ArrowLeft size={16} aria-hidden="true" /> {inFolder ? project.name : organisation.name}
    </Link>}
    navigation={<ProjectNavigation organisationId={organisationId} projectId={projectId}
      archived={Boolean(project.archivedAt)} owner={organisation.role === "owner"}
      entries={paths} selected={inFolder ? current?.id ?? "root" : undefined} canMove={canCreate} />}>
    {current && <nav className="revision-navigation library-path" aria-label={t("folderPath")}>
      <FolderDropLink folder="root" canMove={canCreate} href={projectFoldersHref(projectHref)}>{t("folders")}</FolderDropLink>
      {location.path.slice(0, -1).map(ancestor => <FolderDropLink key={ancestor.id} folder={ancestor.id} canMove={canCreate}
        href={projectFoldersHref(projectHref, ancestor.id)}>{ancestor.name}</FolderDropLink>)}
      <span aria-current="location">{current.name}</span>
    </nav>}
    <header className="workspace-intro project-heading">
      <h1>{inFolder ? current?.name ?? t("folderHeading") : project.name}</h1>
      {project.archivedAt && <span className="role-label">{t("archived")}</span>}
      {canCreate && <div className="project-heading-actions">
        <a className={buttonVariants({ variant: "outline" })} href="#create-folder"><FolderPlus />{t(current ? "createSubfolder" : "createFolder")}</a>
        {inFolder ? <a className={buttonVariants()} href="#create-draft"><Plus />{t("newContract")}</a>
          : <Link className={buttonVariants()} href={projectHref + "/contracts/new"}><Plus />{t("newContract")}</Link>}
      </div>}
    </header>
    <section className="workspace-projects contract-library" aria-labelledby="project-contracts-title">
      <h2 className="sr-only" id="project-contracts-title">{t("contracts")}</h2>
      <nav className="revision-navigation" aria-label={t("contractList")}>
        <Link href={viewHref(false)} aria-current={favouritesOnly ? undefined : "page"}>{t("allContracts")} <span aria-hidden="true">{contracts.length}</span></Link>
        <Link href={viewHref(true)} aria-current={favouritesOnly ? "page" : undefined}><Star size={15} />{t("favourites")}</Link>
      </nav>
      <ContractListLayout key={projectId} labels={{ group: t("layout"), list: t("list"), cards: t("cards") }} storageKey={`crossclause:contract-layout:${identity.actor.id}:${projectId}`}
        filters={
          <ContractTagFilter key={`[${reviewFilter ?? ""},${contractType ?? ""},${recordedParty ?? ""},${tagFilter.selected ?? ""}]`}
            compactQuery={inFolder} action={inFolder ? projectFoldersHref(projectHref) : projectHref} choices={tagFilter.choices} selected={tagFilter.selected}
            labels={{ tag: t("tag"), all: t("allTags"), apply: t(inFolder ? "applyTag" : "applyFilters") }}
            context={favouritesOnly ? { name: "view", value: "favourites" } : undefined}>
            {current && <input type="hidden" name="folder" value={current.id} />}
            {canSeeReview && <div className="identity-input">
              <label htmlFor="contract-review-filter">{t("reviewStatus")}</label>
              <select id="contract-review-filter" name="review" defaultValue={reviewFilter ?? ""}>
                <option value="">{t("allReviewStatuses")}</option>
                {contractReviewStatuses.map(status => <option value={status} key={status}>{t(`reviewStatuses.${status}`)}</option>)}
              </select>
            </div>}
            <ProjectListFacet name="type" label={t("contractType")} all={t("allContractTypes")}
              choices={sortedFacets(types)} selected={contractType} />
            <ProjectListFacet name="party" label={t("recordedParty")} all={t("allRecordedParties")}
              choices={sortedFacets(parties)} selected={recordedParty} />
          </ContractTagFilter>
        }>
        {visible.length ? groups.filter(group => group.items.length > 0).map(group => <section key={group.title} className="contract-layout-group"
          aria-label={group.title || (favouritesOnly ? t("otherFavourites") : t("otherContracts"))}>
          {group.title && <h3>{group.title}</h3>}
          <Table className="library-table" aria-label={group.title || t("contracts")}>
            <TableHeader><TableRow>
              <TableHead scope="col">{t("contractTitle")}</TableHead>
              <TableHead scope="col">{t("contractType")}</TableHead>
              {!inFolder && <TableHead scope="col">{t("folder")}</TableHead>}
              {canSeeReview && <TableHead scope="col">{t("reviewStatus")}</TableHead>}
              <TableHead scope="col">{t("actions")}</TableHead>
            </TableRow></TableHeader>
            <TableBody>{group.items.map(contract => {
              const folderName = contract.folderId ? folderNames.get(contract.folderId) : t("root")
              const canMove = canCreate && paths.length > 0
              return <TableRow key={contract.id} className="project-contract-entry">
                <TableCell>
                  <div className="library-document">
                    {canMove && <ContractDragHandle contract={contract.id} />}
                    <Link href={`${projectHref}/contracts/${contract.id}`} className="library-link"
                      aria-labelledby={`contract-title-${contract.id}`}
                      aria-describedby={[
                        contract.reviewStatus && `contract-review-status-${contract.id}`,
                        tags.has(contract.id) && `contract-tags-${contract.id}`,
                      ].filter(Boolean).join(" ") || undefined}>
                      <FileText size={18} aria-hidden="true" />
                      <span className="organisation-title">
                        <strong id={`contract-title-${contract.id}`}>{contract.title}</strong>
                        <ContractTagLabels id={`contract-tags-${contract.id}`} labels={tags.get(contract.id)} />
                      </span>
                      {previews?.has(contract.id) && <ContractCardThumbnail title={contract.title} excerpt={previews.get(contract.id) ?? null} />}
                    </Link>
                  </div>
                </TableCell>
                <TableCell className="library-kind">{types.get(contract.type)}</TableCell>
                {!inFolder && <TableCell>{folderName && <Link className="library-location"
                  aria-label={t("openFolder", { name: folderName })} href={projectFoldersHref(projectHref, contract.folderId ?? undefined)}>
                  <Folder size={14} aria-hidden="true" />{folderName}
                </Link>}</TableCell>}
                {canSeeReview && <TableCell>{contract.reviewStatus && <span id={`contract-review-status-${contract.id}`}
                  data-status={contract.reviewStatus} className="contract-review-status">{t(`reviewStatuses.${contract.reviewStatus}`)}</span>}</TableCell>}
                <TableCell>
                  <div className="library-actions">
                    <ContractShortcutForm type="favourite" selected={favourites.has(contract.id)}
                      label={t("favourite", { title: contract.title })} help={t(favourites.has(contract.id) ? "removeFavourite" : "addFavourite")}
                      action={updateContractFavourite.bind(null, organisationId, projectId, contract.id, !favourites.has(contract.id))} />
                    {canCreate && <ContractShortcutForm type="pin" selected={pinned.has(contract.id)}
                      label={t("pin", { title: contract.title })} help={t(pinned.has(contract.id) ? "removePin" : "addPin")}
                      action={updateContractPin.bind(null, organisationId, projectId, contract.id, !pinned.has(contract.id))} />}
                    {canMove && <MoveContractForm contract={contract.id}
                      destinations={destinations} source={contract.folderId ?? "root"}
                      action={moveProjectContract.bind(null, organisationId, projectId, contract.id, contract.folderVersion)} />}
                  </div>
                </TableCell>
              </TableRow>
            })}</TableBody>
          </Table>
        </section>) : <p className="projects-empty">{reviewFilter || contractType || recordedParty ? t("emptyFilters") : tagFilter.selected ? t(inFolder ? "emptyFolderTag" : "emptyTag") :
          favouritesOnly ? t("emptyFavourites") : t(inFolder ? "emptyFolder" : "empty")}</p>}
      </ContractListLayout>
      {canCreate && <div className="contract-create-actions" id="create-draft" tabIndex={-1}>
        {inFolder && <p className="library-destination"><Folder size={16} aria-hidden="true" />{destination}</p>}
        <DraftCreationForm key={current?.id ?? "root"} action={addContract.bind(null, organisationId, projectId, randomUUID(), current?.id ?? null)}
          createLabel={t("createBlank")} nameLimit={contractTitleLimit}
          labels={{ title: t("contractTitle"), creating: t("creating"), lawFields: {
            law: t("governingLaw"), later: t("chooseLawLater"), other: t("otherLaw"), custom: t("customLaw"),
          } }} />
        {!inFolder && <Link className={buttonVariants({ variant: "outline" })} href={projectHref + "/templates"}><LayoutTemplate />{t("browseStarters")}</Link>}
      </div>}
    </section>
    {canCreate && <section id="create-folder" className="library-management" tabIndex={-1}>
      {inFolder && <p className="library-destination"><Folder size={16} aria-hidden="true" />{destination}</p>}
      <NameForm key={current?.id ?? "root"} action={addProjectFolder.bind(null, organisationId, projectId, current?.id ?? null, randomUUID())}
        label={t("newFolder")} nameLimit={projectNameLimit} createLabel={t("createFolder")} pendingLabel={t("creating")} />
      {current && <section aria-label={t("renameFolder")}>
        <NameForm key={current.id + ":" + current.version} label={t("folderName")} nameLimit={projectNameLimit}
          initialName={current.name} createLabel={t("saveName")} pendingLabel={t("creating")}
          action={updateProjectFolderName.bind(null, organisationId, projectId, current.id, current.version)} />
      </section>}
    </section>}
  </WorkspaceFrame></FolderDragProvider>
}
