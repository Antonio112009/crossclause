// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { writableOrganisationIdentity } from "@/app/_identity"
import { parseWorkspaceSearch, type RevisionSearchState } from "@/lib/workspace-search"
import { validUuid } from "@/server/organisations"
import { searchSavedRevision } from "@/server/workspace-search"
import { reportFailure } from "@/server/diagnostics"

export async function searchRevision(organisationId: string, projectId: string, contractId: string, revision: number,
  _previous: RevisionSearchState, form: FormData): Promise<RevisionSearchState> {
  if (![organisationId, projectId, contractId].every(validUuid) || !Number.isInteger(revision) ||
    revision < 1 || revision > 2_147_483_647) return { hits: null, error: "unavailable" }
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return { hits: null, error: "unavailable" }
  const query = parseWorkspaceSearch(form.get("query"))
  if (!query) return { hits: null, error: "query" }
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  try {
    const hits = await searchSavedRevision(identity.runtime.applicationPool, scope, revision, query)
    return hits ? { hits } : { hits: null, error: "unavailable" }
  } catch (error) {
    reportFailure("request", error)
    return { hits: null, error: "failed" }
  }
}
