// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { writableOrganisationIdentity } from "@/app/_identity"
import { parseCatalogueClausePurpose } from "@/lib/catalogue-clause-purpose"
import {
  isWorkspaceSearchApproval, parseWorkspaceSearch, parseWorkspaceSearchDates,
  parseWorkspaceSearchLaw, parseWorkspaceSearchRole, parseWorkspaceSearchStarter, parseWorkspaceSearchTag, type WorkspaceSearchState,
} from "@/lib/workspace-search"
import { searchNamedVersions } from "@/server/named-version-search"
import { readOrganisation, validUuid } from "@/server/organisations"
import { searchWorkspace } from "@/server/workspace-search"
import { reportFailure } from "@/server/diagnostics"

export async function searchOrganisation(organisationId: string, _previous: WorkspaceSearchState,
  form: FormData): Promise<WorkspaceSearchState> {
  if (!validUuid(organisationId)) return { hits: null, error: "unavailable" }
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) {
    return { hits: null, error: "unverified" }
  }
  const query = parseWorkspaceSearch(form.get("query"))
  if (!query) return { hits: null, error: "query" }
  const project = form.get("project") || null
  if (project !== null && (typeof project !== "string" || !validUuid(project))) {
    return { hits: null, error: "project" }
  }
  const projectClient = form.get("projectClient") || null
  if (projectClient !== null && (typeof projectClient !== "string" || !validUuid(projectClient))) {
    return { hits: null, error: "client" }
  }
  const law = parseWorkspaceSearchLaw(form.get("law"), form.get("lawName"))
  if (law === undefined) return { hits: null, error: "law" }
  const approval = form.get("approval") || null
  if (approval !== null && !isWorkspaceSearchApproval(approval)) return { hits: null, error: "approval" }
  const partyRole = parseWorkspaceSearchRole(form.get("partyRole"))
  const dates = parseWorkspaceSearchDates(form.get("dateStart"), form.get("dateEnd"))
  if (!dates) return { hits: null, error: "dates" }
  const contractTag = parseWorkspaceSearchTag(form.get("contractTag"))
  if (contractTag === undefined) return { hits: null, error: "tag" }
  const starter = parseWorkspaceSearchStarter(form.get("starter"))
  if (starter === undefined) return { hits: null, error: "starter" }
  const purpose = parseCatalogueClausePurpose(form.get("purpose"))
  if (purpose === undefined) return { hits: null, error: "purpose" }
  const includeArchived = form.get("includeArchived") === "on"
  const includeNamedVersions = form.get("includeNamedVersions") === "on"
  const includeLinkedDefinitions = form.get("includeLinkedDefinitions") === "on"
  if (partyRole === undefined) return { hits: null, error: "role" }
  const scope = { organisationId, actorId: identity.actor.id }
  const pool = identity.runtime.applicationPool
  try {
    const organisation = await readOrganisation(pool, scope)
    if (!organisation) return { hits: null, error: "unavailable" }
    if (approval && organisation.role === "reader") return { hits: null, error: "reviewAccess" }
    if (partyRole && organisation.role !== "owner" && organisation.role !== "editor") {
      return { hits: null, error: "roleAccess" }
    }
    const [hits, namedVersions] = await Promise.all([
      searchWorkspace(pool, scope, project, query, law, approval, partyRole,
        includeArchived, dates, contractTag, starter, purpose, includeLinkedDefinitions, projectClient),
      includeNamedVersions && !purpose ? searchNamedVersions(pool, scope, {
        projectId: project, projectClient, query, law, approval, partyRole, includeArchived, dates, contractTag, starter,
      }) : [],
    ])
    return { hits: [...hits, ...namedVersions] }
  } catch (error) {
    reportFailure("request", error)
    return { hits: null, error: "failed" }
  }
}
