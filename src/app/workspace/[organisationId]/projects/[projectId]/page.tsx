// SPDX-License-Identifier: AGPL-3.0-only
import { createHash, randomUUID } from "node:crypto"
import Link from "next/link"
import { notFound } from "next/navigation"
import { NextIntlClientProvider } from "next-intl"
import { getFormatter, getLocale, getMessages, getTranslations } from "next-intl/server"
import { Check, FileText, Undo2 } from "lucide-react"
import { ContractListLayout } from "@/components/contract-list-layout"
import { ContractCardThumbnail } from "@/components/contract-card-thumbnail"
import { ContractTagFilter } from "@/components/contract-tag-filter"
import { ContractTagLabels } from "@/components/contract-tag-labels"
import { listContractCardPreviews } from "@/server/contract-card-previews"
import { IdentityUnavailable } from "@/components/identity-shell"
import { WorkspaceShell } from "@/app/workspace/_shell"
import { DraftCreationForm } from "@/components/draft-creation-form"
import { buttonVariants } from "@/components/ui/button"
import { contractTagFilter } from "@/lib/contract-tags"
import { findStarterTemplate } from "@/lib/starter-templates"
import { workspaceIdentity } from "@/app/_identity"
import { readOrganisation, validUuid } from "@/server/organisations"
import { readProject } from "@/server/projects"
import { contractReviewStatuses, contractTitleLimit, listProjectContractEntries } from "@/server/contracts"
import { listFavouriteContractIds } from "@/server/contract-favourites"
import { listPinnedContractIds } from "@/server/contract-pins"
import { listContractTags } from "@/server/contract-tags"
import { addContract, updateContractFavourite, updateContractPin } from "./actions"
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

export default async function ProjectPage({ params, searchParams }: {
  params: Promise<{ organisationId: string; projectId: string }>
  searchParams: Promise<{ view?: string | string[]; tag?: string | string[]; review?: string | string[]; type?: string | string[]; party?: string | string[] }>
}) {
  const { organisationId, projectId } = await params
  const identity = await workspaceIdentity(organisationId)
  if (!identity) return <IdentityUnavailable />
  if (!validUuid(organisationId) || !validUuid(projectId)) notFound()

  const scope = { organisationId, actorId: identity.actor.id }
  const pool = identity.runtime.applicationPool
  const parent = await Promise.all([readProject(pool, scope, projectId), readOrganisation(pool, scope)]).catch(() => null)
  if (!parent) return <IdentityUnavailable />
  const [project, organisation] = parent
  const [locale, format, t, { governingLawFields, project: projectMessages }] = await Promise.all([
    getLocale(), getFormatter(), getTranslations("project"), getMessages(),
  ])
  if (!project || !organisation) notFound()
  const projectScope = { ...scope, projectId }
  const results = await Promise.all([
    listProjectContractEntries(pool, projectScope), listFavouriteContractIds(pool, projectScope), listPinnedContractIds(pool, projectScope),
    listContractTags(pool, projectScope),
  ]).catch(() => null)
  if (!results) return <IdentityUnavailable />
  const [contracts, favouriteIds, pinnedIds, tags] = results
  const favourites = new Set(favouriteIds)
  const pinned = new Set(pinnedIds)
  const search = await searchParams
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
    return { ...contract, type, typeName, partyIds }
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
    if (favourites) query.set("view", "favourites")
    if (tagFilter.selected) query.set("tag", tagFilter.selected)
    if (reviewFilter) query.set("review", reviewFilter)
    if (contractType) query.set("type", contractType)
    if (recordedParty) query.set("party", recordedParty)
    return query.size ? projectHref + "?" + query : projectHref
  }

  return <WorkspaceShell organisationId={organisationId} projectId={projectId} overview><NextIntlClientProvider messages={{ governingLawFields, project: projectMessages }}>
    <header className="workspace-intro project-heading">
      <h1>{project.name}</h1>
      {project.archivedAt && <span className="role-label">{t("archived")}</span>}
      {canCreate && <Link className={buttonVariants()} href={projectHref + "/contracts/new"}>{t("newContract")}</Link>}
    </header>
    <section className="workspace-projects" aria-labelledby="project-contracts-title">
      <h2 id="project-contracts-title">{t("contracts")}</h2>
      <nav className="revision-navigation" aria-label={t("contractList")}>
        <Link href={viewHref(false)} aria-current={favouritesOnly ? undefined : "page"}>{t("allContracts")}</Link>
        <Link href={viewHref(true)} aria-current={favouritesOnly ? "page" : undefined}>{t("favourites")}</Link>
      </nav>
      <ContractTagFilter key={`[${reviewFilter ?? ""},${contractType ?? ""},${recordedParty ?? ""},${tagFilter.selected ?? ""}]`}
        action={projectHref} choices={tagFilter.choices} selected={tagFilter.selected}
        context={favouritesOnly ? { name: "view", value: "favourites" } : undefined}>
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
      <ContractListLayout key={projectId} storageKey={`crossclause:contract-layout:${identity.actor.id}:${projectId}`}>
        {visible.length ? groups.filter(group => group.items.length > 0).map(group => <section key={group.title} className="contract-layout-group"
          aria-label={group.title || (favouritesOnly ? t("otherFavourites") : t("otherContracts"))}>
          {group.title && <h3>{group.title}</h3>}
          <p className="project-contract-columns" aria-hidden="true">
            <span>{t("contractTitle")}</span><span>{t("type")}</span><span>{canSeeReview && t("status")}</span><span>{t("lastSave")}</span>
          </p>
          <ul className="organisation-list project-contract-list">
            {group.items.map(contract => <li key={contract.id} className="project-contract-entry">
              <Link href={`${projectHref}/contracts/${contract.id}`} className="organisation-link"
                aria-labelledby={`contract-title-${contract.id}`}
                aria-describedby={[
                  contract.reviewStatus && `contract-review-status-${contract.id}`,
                  tags.has(contract.id) && `contract-tags-${contract.id}`,
                  `contract-type-${contract.id}`, contract.savedAt && `contract-saved-${contract.id}`,
                ].filter(Boolean).join(" ") || undefined}>
                <span className="file-icon" aria-hidden="true"><FileText size={20} /></span>
                <span className="organisation-title">
                  <strong id={`contract-title-${contract.id}`}>{contract.title}</strong>
                  <ContractTagLabels id={`contract-tags-${contract.id}`} labels={tags.get(contract.id)} />
                </span>
                <span id={`contract-type-${contract.id}`} className="project-contract-type">{contract.typeName}</span>
                <span className="project-contract-status">
                  {contract.reviewStatus && <span id={`contract-review-status-${contract.id}`} className="contract-review-status"
                    data-status={contract.reviewStatus}>
                    {contract.reviewStatus === "approved" && <Check size={14} aria-hidden="true" />}
                    {contract.reviewStatus === "returned" && <Undo2 size={14} aria-hidden="true" />}
                    {t(`reviewStatuses.${contract.reviewStatus}`)}
                  </span>}
                </span>
                {contract.savedAt && <span id={`contract-saved-${contract.id}`} className="project-contract-saved">
                  <span>{contract.savedBy}</span>{" "}
                  <time dateTime={contract.savedAt.toISOString()}>{format.dateTime(contract.savedAt, { dateStyle: "medium" })}</time>
                </span>}
                {previews?.has(contract.id) && <ContractCardThumbnail title={contract.title} excerpt={previews.get(contract.id) ?? null} />}
              </Link>
              <div className="project-contract-shortcuts">
                <ContractShortcutForm type="favourite" selected={favourites.has(contract.id)}
                  label={t("favourite", { title: contract.title })} help={t(favourites.has(contract.id) ? "removeFavourite" : "addFavourite")}
                  action={updateContractFavourite.bind(null, organisationId, projectId, contract.id, !favourites.has(contract.id))} />
                {canCreate && <ContractShortcutForm type="pin" selected={pinned.has(contract.id)}
                  label={t("pin", { title: contract.title })} help={t(pinned.has(contract.id) ? "removePin" : "addPin")}
                  action={updateContractPin.bind(null, organisationId, projectId, contract.id, !pinned.has(contract.id))} />}
              </div>
            </li>)}
          </ul>
        </section>) : <p className="projects-empty">{reviewFilter || contractType || recordedParty ? t("emptyFilters") : tagFilter.selected ? t("emptyTag") :
          favouritesOnly ? t("emptyFavourites") : t("empty")}</p>}
      </ContractListLayout>
    </section>
    {canCreate && <section className="workspace-projects" aria-labelledby="quick-draft-title">
      <h2 id="quick-draft-title">{t("quickDraft")}</h2>
      <div className="contract-create-actions">
        <DraftCreationForm action={addContract.bind(null, organisationId, projectId, randomUUID())}
          createLabel={t("createBlank")} nameLimit={contractTitleLimit} />
        <Link className={buttonVariants({ variant: "outline" })} href={projectHref + "/templates"}>{t("browseStarters")}</Link>
      </div>
    </section>}
  </NextIntlClientProvider></WorkspaceShell>
}
