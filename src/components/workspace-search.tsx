// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { startTransition, useActionState, useState, type FormEvent } from "react"
import Link from "next/link"
import { ArrowRight, Search } from "lucide-react"
import { Button, buttonVariants } from "@/components/ui/button"
import { draftingRoleLimit } from "@/lib/drafting-brief"
import { governingLawNameLimit, governingLaws } from "@/lib/governing-law"
import { contractLink } from "@/lib/contract-links"
import { projectFoldersHref } from "@/lib/project-folders"
import { searchApprovalLabels, searchKinds, searchQueryLimit, searchResultLimit, type WorkspaceSearchHit, type WorkspaceSearchState } from "@/lib/workspace-search"

function hitHref(organisationId: string, hit: WorkspaceSearchHit) {
  const organisation = "/workspace/" + organisationId
  const project = hit.projectId ? organisation + "/projects/" + hit.projectId : organisation
  if (hit.folderId) return projectFoldersHref(project, hit.folderId)
  if (hit.clientId) return project + "/clients#client-" + hit.clientId
  if (!hit.contractId) return project
  const contract = `${project}/contracts/${hit.contractId}`
  if (hit.noteId) return `${contract}/notes#note-${hit.noteId}`
  return hit.clause || hit.approval || hit.partyRole || hit.archived ? contractLink(contract, { revision: hit.revision ?? undefined, clause: hit.clause ?? undefined }) : contract
}

function comparisonValue(hit: WorkspaceSearchHit) {
  return hit.kind === "clause" && !hit.archived && hit.projectId && hit.contractId && hit.revision && hit.clause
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
  if (!hits.length) return <>
    <p className="projects-empty">No matches. Try different words or another project.</p>
    {filtered && <p className="projects-empty">You can also remove a filter to broaden the search.</p>}
  </>
  return <div className="workspace-search-results">
    {Object.entries(searchKinds).map(([kind, label]) => {
      const group = hits.filter(hit => hit.kind === kind)
      if (!group.length) return null
      return <section className="workspace-projects" key={kind} aria-labelledby={`search-${kind}`}>
        <h2 id={`search-${kind}`}>{label}</h2>
        {group.length === searchResultLimit && <p className="projects-empty">Showing the first {searchResultLimit} matches.</p>}
        <ul className="organisation-list">
          {group.map(hit => {
            const href = hitHref(organisationId, hit)
            const source = [hit.kind !== "project" ? hit.projectName : undefined, hit.archived ? "Archived project" : undefined,
              hit.clause ? hit.contractTitle : undefined, hit.clause || hit.approval || hit.partyRole ? `Revision ${hit.revision}` : undefined,
              hit.approval ? searchApprovalLabels[hit.approval] : undefined,
              hit.partyRole ? `Our role · ${hit.partyRole}` : undefined].filter(Boolean).join(" · ")
            const value = comparisonValue(hit)
            const included = clauses.some(clause => clause.value === value)
            return <li className={value ? "clause-search-result" : undefined} key={href}>
              <Link href={href} className="organisation-link workspace-search-result">
                <span className="organisation-title">
                  <strong>{hit.title}</strong>
                  {source && <span>{source}</span>}
                  {hit.snippet && <span className="workspace-search-snippet">{hit.snippet}</span>}
                </span>
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
              {value && <label className="clause-search-select">
                <input type="checkbox" checked={included} disabled={clauses.length >= 2 && !included}
                  aria-label={`Compare ${hit.title} from ${hit.contractTitle}, revision ${hit.revision}`}
                  onChange={() => selectClause({ value, title: hit.title, contract: hit.contractTitle })} />
                Compare
              </label>}
            </li>
          })}
        </ul>
      </section>
    })}
  </div>
}

export function WorkspaceSearch({ organisationId, projects, project, canFilterReview, canFilterRole, action }: {
  organisationId: string
  projects: { id: string; name: string; archived: boolean }[]
  project?: string
  canFilterReview: boolean
  canFilterRole: boolean
  action: (_previous: WorkspaceSearchState, form: FormData) => Promise<WorkspaceSearchState>
}) {
  const [state, submit, pending] = useActionState(action, { hits: null })
  const [query, setQuery] = useState("")
  const [selected, setSelected] = useState(project ?? "")
  const [includeArchived, setIncludeArchived] = useState(false)
  const [law, setLaw] = useState("")
  const [lawName, setLawName] = useState("")
  const [approval, setApproval] = useState("")
  const [partyRole, setPartyRole] = useState("")
  const [filtered, setFiltered] = useState(false)
  const [clauses, setClauses] = useState<SelectedClause[]>([])

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = new FormData(event.currentTarget)
    setFiltered(Boolean(law || approval || partyRole.trim()))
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
    <form className="identity-form workspace-search-form" action={submit} onSubmit={search} role="search" aria-label="Organisation search">
      <div className="identity-input">
        <label htmlFor="workspace-search-query">Words or quoted phrase</label>
        <input id="workspace-search-query" name="query" type="search" value={query} onChange={event => setQuery(event.target.value)}
          maxLength={searchQueryLimit} autoComplete="off" required />
      </div>
      <div className="identity-input">
        <label htmlFor="workspace-search-project">Project</label>
        <select id="workspace-search-project" name="project" value={selected} onChange={event => setSelected(event.target.value)}>
          <option value="">All visible projects</option>
          {projects.filter(item => includeArchived || !item.archived).map(item => <option key={item.id} value={item.id}>
            {item.name}{item.archived ? " · Archived" : ""}
          </option>)}
        </select>
      </div>
      <div className="identity-input">
        <label htmlFor="workspace-search-law">Governing law</label>
        <select id="workspace-search-law" name="law" value={law} onChange={event => setLaw(event.target.value)}>
          <option value="">All governing laws</option>
          {Object.entries(governingLaws).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
          <option value="other">Other named law</option>
          <option value="unset">No law selected</option>
        </select>
      </div>
      {law === "other" && <div className="identity-input">
        <label htmlFor="workspace-search-law-name">Name of governing law</label>
        <input id="workspace-search-law-name" name="lawName" value={lawName} onChange={event => setLawName(event.target.value)}
          maxLength={governingLawNameLimit} required />
      </div>}
      {canFilterReview && <div className="identity-input">
        <label htmlFor="workspace-search-approval">Internal review status</label>
        <select id="workspace-search-approval" name="approval" value={approval} onChange={event => setApproval(event.target.value)}>
          <option value="">All review statuses</option>
          {Object.entries(searchApprovalLabels).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
        </select>
      </div>}
      {canFilterRole && <div className="identity-input">
        <label htmlFor="workspace-search-role">Our party’s role</label>
        <input id="workspace-search-role" name="partyRole" value={partyRole} onChange={event => setPartyRole(event.target.value)}
          maxLength={draftingRoleLimit} autoComplete="off" />
      </div>}
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="includeArchived" checked={includeArchived} onChange={event => {
          const checked = event.currentTarget.checked
          if (!checked && projects.some(item => item.id === selected && item.archived)) setSelected("")
          setIncludeArchived(checked)
        }} />
        Include archived projects
      </label>
      <Button type="submit" disabled={pending}><Search aria-hidden="true" /> {pending ? "Searching…" : "Search"}</Button>
    </form>
    <div role="status" className="workspace-search-status">
      {pending ? "Searching…" : state.hits?.length ? `${state.hits.length} ${state.hits.length === 1 ? "match found" : "matches found"}.` : ""}
    </div>
    {state.error && <p className="identity-error" role="alert">{state.error}</p>}
    {clauses.length > 0 && <div className="clause-search-selection" role="group" aria-label="Selected clauses">
      <ul>{clauses.map(clause => <li key={clause.value}>
        <Button type="button" variant="outline" size="sm" onClick={() => selectClause(clause)}
          aria-label={`Remove ${clause.title} from ${clause.contract} from the comparison`}>
          {clause.title} · {clause.contract} <span aria-hidden="true">×</span>
        </Button>
      </li>)}</ul>
      {compareHref ? <Link className={buttonVariants()} href={compareHref} prefetch={false}>Compare selected clauses</Link>
        : <p role="status">Select one more clause to compare.</p>}
    </div>}
    {state.hits && <SearchHits organisationId={organisationId} hits={state.hits} clauses={clauses} selectClause={selectClause} filtered={filtered} />}
  </>
}
