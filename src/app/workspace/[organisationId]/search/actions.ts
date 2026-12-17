// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { headers } from "next/headers"
import { workspaceIdentity } from "@/app/_identity"
import { isWorkspaceSearchApproval, parseWorkspaceSearch, parseWorkspaceSearchLaw, parseWorkspaceSearchRole, type WorkspaceSearchState } from "@/lib/workspace-search"
import { readOrganisation, validUuid } from "@/server/organisations"
import { searchWorkspace } from "@/server/workspace-search"

export async function searchOrganisation(organisationId: string, _previous: WorkspaceSearchState,
  form: FormData): Promise<WorkspaceSearchState> {
  if (!validUuid(organisationId)) return { hits: null, error: "This organisation is unavailable." }
  const identity = await workspaceIdentity()
  if (!identity || (await headers()).get("origin") !== identity.runtime.origin) {
    return { hits: null, error: "Could not verify this search." }
  }
  const query = parseWorkspaceSearch(form.get("query"))
  if (!query) return { hits: null, error: "Enter a word or a phrase in quotation marks." }
  const project = form.get("project") || null
  if (project !== null && (typeof project !== "string" || !validUuid(project))) {
    return { hits: null, error: "Choose a project from the list." }
  }
  const law = parseWorkspaceSearchLaw(form.get("law"), form.get("lawName"))
  if (law === undefined) return { hits: null, error: "Choose a governing law or enter its full name." }
  const approval = form.get("approval") || null
  if (approval !== null && !isWorkspaceSearchApproval(approval)) return { hits: null, error: "Choose a review status from the list." }
  const partyRole = parseWorkspaceSearchRole(form.get("partyRole"))
  const includeArchived = form.get("includeArchived") === "on"
  if (partyRole === undefined) return { hits: null, error: "Enter a valid role from the drafting brief." }
  const scope = { organisationId, actorId: identity.actor.id }
  const pool = identity.runtime.applicationPool
  try {
    const organisation = await readOrganisation(pool, scope)
    if (!organisation) return { hits: null, error: "This organisation is unavailable." }
    if (approval && organisation.role === "reader") return { hits: null, error: "Review status requires access to internal reviews." }
    if (partyRole && organisation.role !== "owner" && organisation.role !== "editor") {
      return { hits: null, error: "The role filter requires access to edit drafting briefs." }
    }
    return { hits: await searchWorkspace(pool, scope, project, query, law, approval, partyRole, includeArchived) }
  } catch {
    return { hits: null, error: "Could not search this organisation. Try again." }
  }
}
