// SPDX-License-Identifier: AGPL-3.0-only
"use client"

import { useActionState, useState } from "react"
import Link from "next/link"
import { ArrowRight, Search } from "lucide-react"
import { Button } from "@/components/ui/button"
import { contractLink } from "@/lib/contract-links"
import { projectFoldersHref } from "@/lib/project-folders"
import { searchKinds, searchQueryLimit, searchResultLimit, type WorkspaceSearchHit, type WorkspaceSearchState } from "@/lib/workspace-search"

function hitHref(organisationId: string, hit: WorkspaceSearchHit) {
  const organisation = "/workspace/" + organisationId
  const project = hit.projectId ? organisation + "/projects/" + hit.projectId : organisation
  if (hit.folderId) return projectFoldersHref(project, hit.folderId)
  if (hit.clientId) return project + "/clients#client-" + hit.clientId
  if (!hit.contractId) return project
  const contract = `${project}/contracts/${hit.contractId}`
  if (hit.noteId) return `${contract}/notes#note-${hit.noteId}`
  return hit.clause ? contractLink(contract, { revision: hit.revision ?? undefined, clause: hit.clause }) : contract
}

function SearchHits({ organisationId, hits }: { organisationId: string; hits: WorkspaceSearchHit[] }) {
  if (!hits.length) return <p className="projects-empty">No matches. Try different words or another project.</p>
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
            const source = [hit.kind !== "project" ? hit.projectName : undefined,
              hit.clause ? hit.contractTitle : undefined, hit.clause ? `Revision ${hit.revision}` : undefined].filter(Boolean).join(" · ")
            return <li key={href}>
              <Link href={href} className="organisation-link workspace-search-result">
                <span className="organisation-title">
                  <strong>{hit.title}</strong>
                  {source && <span>{source}</span>}
                  {hit.snippet && <span className="workspace-search-snippet">{hit.snippet}</span>}
                </span>
                <ArrowRight size={16} aria-hidden="true" />
              </Link>
            </li>
          })}
        </ul>
      </section>
    })}
  </div>
}

export function WorkspaceSearch({ organisationId, projects, project, action }: {
  organisationId: string
  projects: { id: string; name: string }[]
  project?: string
  action: (_previous: WorkspaceSearchState, form: FormData) => Promise<WorkspaceSearchState>
}) {
  const [state, submit, pending] = useActionState(action, { hits: null })
  const [query, setQuery] = useState("")
  const [selected, setSelected] = useState(project ?? "")
  return <>
    <form className="identity-form workspace-search-form" action={submit} role="search" aria-label="Organisation search">
      <div className="identity-input">
        <label htmlFor="workspace-search-query">Words or quoted phrase</label>
        <input id="workspace-search-query" name="query" type="search" value={query} onChange={event => setQuery(event.target.value)}
          maxLength={searchQueryLimit} autoComplete="off" required />
      </div>
      <div className="identity-input">
        <label htmlFor="workspace-search-project">Project</label>
        <select id="workspace-search-project" name="project" value={selected} onChange={event => setSelected(event.target.value)}>
          <option value="">All visible projects</option>
          {projects.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
        </select>
      </div>
      <Button type="submit" disabled={pending}><Search aria-hidden="true" /> {pending ? "Searching…" : "Search"}</Button>
    </form>
    <div role="status" className="workspace-search-status">
      {pending ? "Searching…" : state.hits?.length ? `${state.hits.length} ${state.hits.length === 1 ? "match found" : "matches found"}.` : ""}
    </div>
    {state.error && <p className="identity-error" role="alert">{state.error}</p>}
    {state.hits && <SearchHits organisationId={organisationId} hits={state.hits} />}
  </>
}
