// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { startTransition, useActionState, useId, useState, type FormEvent } from "react"
import Link from "next/link"
import { useFormatter, useLocale, useTranslations } from "next-intl"
import { ArrowRight, ExternalLink, Search } from "lucide-react"
import { Button, buttonVariants } from "@/components/ui/button"
import { draftingRoleLimit } from "@/lib/drafting-brief"
import { governingLawNameLimit, governingLaws } from "@/lib/governing-law"
import { contractTagLimit } from "@/lib/contract-tags"
import { catalogueClausePurposes } from "@/lib/catalogue-clause-purpose"
import { discussionReplyAnchor } from "@/lib/clause-notes"
import { contractLink } from "@/lib/contract-links"
import { searchScenarios } from "@/lib/scenario-catalogue"
import { scenarioVersion } from "@/lib/scenarios"
import { projectFoldersHref } from "@/lib/project-folders"
import { searchApprovals, searchKinds, searchQueryLimit, searchResultLimit, type WorkspaceSearchHit, type WorkspaceSearchState } from "@/lib/workspace-search"

export function hitHref(organisationId: string, hit: WorkspaceSearchHit, pinRevision = false) {
  const organisation = "/workspace/" + organisationId
  const project = hit.projectId ? organisation + "/projects/" + hit.projectId : organisation
  if (hit.folderId) return projectFoldersHref(project, hit.folderId)
  if (hit.clientId) return project + "/clients#client-" + hit.clientId
  if (hit.template) return project + "/templates/project?" + new URLSearchParams({
    template: hit.template.id, version: String(hit.template.version),
  })
  if (!hit.contractId) return project
  const contract = `${project}/contracts/${hit.contractId}`
  if (hit.snapshotId) return `${contract}/versions#snapshot-${hit.snapshotId}`
  if (hit.decision) return `${contract}/decisions?` + new URLSearchParams({ question: hit.decision.question, entry: hit.decision.id })
  if (hit.rationaleId && hit.clause && hit.revision) {
    return contractLink(contract + "/rationale", { clause: hit.clause, revision: hit.revision }) +
      "&" + new URLSearchParams({ entry: hit.rationaleId })
  }
  if (hit.noteId) {
    const anchor = hit.replyId ? discussionReplyAnchor(hit.noteId, hit.replyId) : "note-" + hit.noteId
    return `${contract}/notes#${anchor}`
  }
  return pinRevision || hit.clause || hit.approval || hit.partyRole || hit.archived || hit.matchedDate || hit.starterVersion
    ? contractLink(contract, { revision: hit.revision ?? undefined, clause: hit.clause ?? undefined })
    : contract
}

function comparisonValue(hit: WorkspaceSearchHit) {
  return (hit.kind === "clause" || hit.kind === "definition") && !hit.archived && hit.projectId && hit.contractId && hit.revision && hit.clause
    ? [hit.projectId, hit.contractId, hit.revision, hit.clause].join("/")
    : null
}

type SelectedClause = { value: string; title: string; contract: string | null }

function SearchHits({ organisationId, hits, clauses, selectClause, filtered }: {
  organisationId: string
  hits: WorkspaceSearchHit[]
  clauses: SelectedClause[]
  selectClause: (clause: SelectedClause) => void
  filtered: boolean
}) {
  const t = useTranslations("workspaceSearch")
  const noteReason = useTranslations("editorInspector.noteReasons")
  const format = useFormatter()
  if (!hits.length) return <>
    <p className="projects-empty">{t("empty")}</p>
    {filtered && <p className="projects-empty">{t("broaden")}</p>}
  </>
  return <div className="workspace-search-results">
    {searchKinds.map(kind => {
      const group = hits.filter(hit => hit.kind === kind)
      if (!group.length) return null
      return <section className="workspace-projects" key={kind} aria-labelledby={`search-${kind}`}>
        <h2 id={`search-${kind}`}>{t(`kinds.${kind}`)}</h2>
        {group.length === searchResultLimit && <p className="projects-empty">{t("limited", { count: searchResultLimit })}</p>}
        <ul className="organisation-list">
          {group.map(hit => {
            const href = hitHref(organisationId, hit)
            const projectName = hit.kind === "client" && !hit.projectId ? t("directory") : hit.projectName
            const source = [hit.kind !== "project" ? projectName : undefined, hit.archived ? t("archived") : undefined,
              hit.clause || hit.snapshotId || hit.decision ? hit.contractTitle : undefined,
              hit.catalogueHeading ? t("catalogueHeading", { heading: hit.catalogueHeading }) : undefined,
              hit.template ? t("templateVersion", { number: hit.template.version }) : undefined,
              hit.starterVersion ? t("starterVersion", { number: hit.starterVersion }) : undefined,
              hit.revision !== null && (hit.clause || hit.snapshotId || hit.decision || hit.approval || hit.partyRole || hit.starterVersion) ? t("revision", { number: hit.revision }) : undefined,
              hit.approval ? t(`reviewStatus.${hit.approval}`) : undefined,
              hit.question ? t(hit.question.resolved ? "questionResolved" : "questionOpen") : undefined,
              hit.partyRole ? t("displayRole", { role: hit.partyRole }) : undefined,
              hit.matchedDate ? format.dateTime(new Date(hit.matchedDate + "T00:00:00Z"),
                { dateStyle: "medium", timeZone: "UTC" }) : undefined].filter(Boolean).join(" · ")
            const value = comparisonValue(hit)
            const included = clauses.some(clause => clause.value === value)
            return <li className={value ? "clause-search-result" : undefined} key={href}>
              <Link href={href} prefetch={hit.noteId || hit.decision || hit.rationaleId ? false : undefined} className="organisation-link workspace-search-result">
                <span className="organisation-title">
                  <strong>{hit.question ? noteReason(hit.question.reason) :
                    hit.kind === "note" || hit.kind === "reply" || hit.kind === "decision" ? t(hit.kind) : hit.title}</strong>
                  {source && <span>{source}</span>}
                  {hit.snippet && <span className="workspace-search-snippet">{hit.snippet}</span>}
                </span>
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
              {value && <label className="clause-search-select">
                <input type="checkbox" checked={included} disabled={clauses.length >= 2 && !included}
                  aria-label={t("compareHit", { title: hit.title, contract: hit.contractTitle ?? "", revision: hit.revision ?? "" })}
                  onChange={() => selectClause({ value, title: hit.title, contract: hit.contractTitle })} />
                {t("compare")}
              </label>}
            </li>
          })}
        </ul>
      </section>
    })}
  </div>
}

function CatalogueHits({ query }: { query: string }) {
  const t = useTranslations("workspaceSearch")
  const locale = useLocale()
  const supplier = searchScenarios(locale, "supplier", query)
  const client = searchScenarios(locale, "client", query)
  const matches = new Map([...supplier, ...client].map(entry => [entry.id, entry]))
  if (!matches.size) return null
  return <section className="workspace-projects" aria-labelledby="search-catalogue">
    <h2 id="search-catalogue">{t("scenarioHits", { version: scenarioVersion })}</h2>
    <p className="projects-empty">{t("scenarioHint")}</p>
    <ul className="organisation-list">
      {[...matches.values()].map(item => <li key={item.id} data-catalogue-scenario={item.id}>
        <details className="workspace-search-result">
          <summary className="cursor-pointer font-medium">{item.title}</summary>
          <p>{item.question}</p>
          {supplier.filter(entry => entry.id === item.id).map(entry =>
            <p key={entry.id}>{t("supplierCheck", { wording: entry.expected })}</p>)}
          {client.filter(entry => entry.id === item.id).map(entry =>
            <p key={entry.id}>{t("clientCheck", { wording: entry.expected })}</p>)}
        </details>
      </li>)}
    </ul>
  </section>
}

export function WorkspaceSearch({ organisationId, projects, project, clients, starters, canFilterReview, canFilterRole, action }: {
  organisationId: string
  projects: { id: string; name: string; archived: boolean }[]
  project?: string
  clients: { id: string; name: string; hasActiveProject: boolean }[]
  starters: { id: string; title: string }[]
  canFilterReview: boolean
  canFilterRole: boolean
  action: (_previous: WorkspaceSearchState, form: FormData) => Promise<WorkspaceSearchState>
}) {
  const t = useTranslations("workspaceSearch")
  const [state, submit, pending] = useActionState(action, { hits: null })
  const [query, setQuery] = useState("")
  const [submitted, setSubmitted] = useState("")
  const [selected, setSelected] = useState(project ?? "")
  const [projectClient, setProjectClient] = useState("")
  const [includeArchived, setIncludeArchived] = useState(false)
  const [includeNamedVersions, setIncludeNamedVersions] = useState(false)
  const [includeLinkedDefinitions, setIncludeLinkedDefinitions] = useState(false)
  const [law, setLaw] = useState("")
  const [lawName, setLawName] = useState("")
  const [approval, setApproval] = useState("")
  const [partyRole, setPartyRole] = useState("")
  const [contractTag, setContractTag] = useState("")
  const [starter, setStarter] = useState("")
  const [purpose, setPurpose] = useState("")
  const [filtered, setFiltered] = useState(false)
  const [clauses, setClauses] = useState<SelectedClause[]>([])
  const compareDescription = useId()

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    setSubmitted(query.trim())
    setFiltered(Boolean(projectClient || law || approval || partyRole.trim() || contractTag.trim() || starter || purpose || fields.get("dateStart") || fields.get("dateEnd")))
    startTransition(() => submit(fields))
  }

  function selectClause(clause: SelectedClause) {
    setClauses(previous => previous.some(item => item.value === clause.value)
      ? previous.filter(item => item.value !== clause.value)
      : previous.length < 2 ? [...previous, clause] : previous)
  }

  const compareHref = clauses.length === 2 ?
    `/workspace/${organisationId}/search/compare?${new URLSearchParams({ left: clauses[0].value, right: clauses[1].value })}` : null
  return <>
    <form className="identity-form workspace-search-form" action={submit} onSubmit={search} role="search" aria-label={t("landmark")}>
      <div className="identity-input">
        <label htmlFor="workspace-search-query">{t("query")}</label>
        <input id="workspace-search-query" name="query" type="search" value={query} onChange={event => setQuery(event.target.value)}
          maxLength={searchQueryLimit} autoComplete="off" required />
      </div>
      <div className="identity-input">
        <label htmlFor="workspace-search-project">{t("project")}</label>
        <select id="workspace-search-project" name="project" value={selected} onChange={event => setSelected(event.target.value)}>
          <option value="">{t("allProjects")}</option>
          {projects.filter(item => includeArchived || !item.archived).map(item => <option key={item.id} value={item.id}>
            {item.archived ? t("archivedOption", { name: item.name }) : item.name}
          </option>)}
        </select>
      </div>
      {clients.length > 0 && <div className="identity-input">
        <label htmlFor="workspace-search-client">{t("projectClient")}</label>
        <select id="workspace-search-client" name="projectClient" value={projectClient}
          onChange={event => setProjectClient(event.target.value)}>
          <option value="">{t("anyProjectClient")}</option>
          {clients.filter(item => includeArchived || item.hasActiveProject).map(item =>
            <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </div>}
      <div className="identity-input">
        <label htmlFor="workspace-search-law">{t("law")}</label>
        <select id="workspace-search-law" name="law" value={law} onChange={event => setLaw(event.target.value)}>
          <option value="">{t("allLaws")}</option>
          {Object.keys(governingLaws).map(code => <option key={code} value={code}>{t(`laws.${code}`)}</option>)}
          <option value="other">{t("otherLaw")}</option>
          <option value="unset">{t("unsetLaw")}</option>
        </select>
      </div>
      {law === "other" && <div className="identity-input">
        <label htmlFor="workspace-search-law-name">{t("lawName")}</label>
        <input id="workspace-search-law-name" name="lawName" value={lawName} onChange={event => setLawName(event.target.value)}
          maxLength={governingLawNameLimit} required />
      </div>}
      {canFilterReview && <div className="identity-input">
        <label htmlFor="workspace-search-approval">{t("review")}</label>
        <select id="workspace-search-approval" name="approval" value={approval} onChange={event => setApproval(event.target.value)}>
          <option value="">{t("allReview")}</option>
          {searchApprovals.map(code => <option key={code} value={code}>{t(`reviewStatus.${code}`)}</option>)}
        </select>
      </div>}
      {canFilterRole && <div className="identity-input">
        <label htmlFor="workspace-search-role">{t("partyRole")}</label>
        <input id="workspace-search-role" name="partyRole" value={partyRole} onChange={event => setPartyRole(event.target.value)}
          maxLength={draftingRoleLimit} autoComplete="off" />
      </div>}
      <div className="identity-input">
        <label htmlFor="workspace-search-tag">{t("tag")}</label>
        <input id="workspace-search-tag" name="contractTag" value={contractTag} onChange={event => setContractTag(event.target.value)}
          maxLength={contractTagLimit} autoComplete="off" />
      </div>
      <div className="identity-input">
        <label htmlFor="workspace-search-starter">{t("starter")}</label>
        <select id="workspace-search-starter" name="starter" value={starter} onChange={event => setStarter(event.target.value)}>
          <option value="">{t("allStarters")}</option>
          {starters.map(({ id, title }) => <option key={id} value={id}>{title}</option>)}
        </select>
      </div>
      <div className="identity-input">
        <label htmlFor="workspace-search-purpose">{t("purpose")}</label>
        <select id="workspace-search-purpose" name="purpose" value={purpose} onChange={event => setPurpose(event.target.value)}>
          <option value="">{t("allPurposes")}</option>
          {catalogueClausePurposes.map(value => <option key={value} value={value}>{t(`purposes.${value}`)}</option>)}
        </select>
      </div>
      <div className="identity-input">
        <label htmlFor="workspace-search-date-start">{t("dateStart")}</label>
        <input id="workspace-search-date-start" name="dateStart" type="date" />
      </div>
      <div className="identity-input">
        <label htmlFor="workspace-search-date-end">{t("dateEnd")}</label>
        <input id="workspace-search-date-end" name="dateEnd" type="date" />
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="includeArchived" checked={includeArchived} onChange={event => {
          const checked = event.currentTarget.checked
          if (!checked && projects.some(item => item.id === selected && item.archived)) setSelected("")
          if (!checked && clients.some(item => item.id === projectClient && !item.hasActiveProject)) setProjectClient("")
          setIncludeArchived(checked)
        }} />
        {t("includeArchived")}
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="includeNamedVersions" checked={includeNamedVersions}
          onChange={event => setIncludeNamedVersions(event.currentTarget.checked)} />
        {t("includeNamedVersions")}
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="includeLinkedDefinitions" checked={includeLinkedDefinitions}
          onChange={event => setIncludeLinkedDefinitions(event.currentTarget.checked)} />
        {t("includeLinkedDefinitions")}
      </label>
      <Button type="submit" disabled={pending}><Search aria-hidden="true" /> {pending ? t("searching") : t("search")}</Button>
    </form>
    <div role="status" className="workspace-search-status">
      {pending ? t("searching") : state.hits?.length ? t("count", { count: state.hits.length }) : ""}
    </div>
    {state.error && <p className="identity-error" role="alert">{t(`errors.${state.error}`)}</p>}
    {clauses.length > 0 && <div className="clause-search-selection" role="group" aria-label={t("selected")}>
      <ul>{clauses.map(clause => <li key={clause.value}>
        <Button type="button" variant="outline" size="sm" onClick={() => selectClause(clause)}
          aria-label={t("removeHit", { title: clause.title, contract: clause.contract ?? "" })}>
          {clause.title} · {clause.contract} <span aria-hidden="true">×</span>
        </Button>
      </li>)}</ul>
      {compareHref ? <>
        <a className={buttonVariants()} href={compareHref} target="_blank" rel="noopener noreferrer" aria-describedby={compareDescription}>
          {t("compareSelected")} <ExternalLink size={16} aria-hidden="true" />
        </a>
        <span id={compareDescription} className="sr-only">{t("comparisonNewTab")}</span>
      </> : <p role="status">{t("selectAnother")}</p>}
    </div>}
    {canFilterRole && !pending && !filtered && state.hits && submitted &&
      <CatalogueHits query={submitted} />}
    {state.hits && <SearchHits organisationId={organisationId} hits={state.hits} clauses={clauses} selectClause={selectClause} filtered={filtered} />}
  </>
}
