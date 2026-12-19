// SPDX-License-Identifier: AGPL-3.0-only
import type { Pool } from "pg"
import type { OwnedSearchAccess, OwnedSearchState } from "../lib/owned-workspace-search.ts"
import type { WorkspaceSearchQuery } from "../lib/workspace-search.ts"
import { listOrganisations, type OrganisationScope } from "./organisations.ts"
import { readOrganisationIsolation } from "./organisation-isolation.ts"
import { searchWorkspace } from "./workspace-search.ts"

async function sharedOwners(pool: Pool, scope: OrganisationScope, factorConfirmed: boolean, selected?: ReadonlySet<string>) {
  const organisations = await listOrganisations(pool, scope.actorId, factorConfirmed)
  const owners = organisations.filter(organisation => organisation.role === "owner" && !organisation.isolated &&
    (!selected || organisation.id === scope.organisationId || selected.has(organisation.id)))
  const verified = await Promise.all(owners.map(async organisation => {
    const policy = await readOrganisationIsolation(pool, { ...scope, organisationId: organisation.id })
    return policy && !policy.isolated ? { id: organisation.id, name: organisation.name, version: policy.version } : null
  }))
  return verified.flatMap(organisation => organisation ? [organisation] : [])
}

export async function listOwnedSearchOrganisations(pool: Pool, scope: OrganisationScope, factorConfirmed: boolean) {
  const organisations = await sharedOwners(pool, scope, factorConfirmed)
  return organisations.some(organisation => organisation.id === scope.organisationId)
    ? organisations.map(({ id, name }) => ({ id, name })) : null
}

export async function recheckOwnedSearchAccess(pool: Pool, scope: OrganisationScope, access: OwnedSearchAccess,
  factorConfirmed: boolean) {
  const versions = new Map(access.sources.map(source => [source.id, source.version]))
  const current = await sharedOwners(pool, scope, factorConfirmed, new Set(versions.keys()))
  if (current.find(organisation => organisation.id === scope.organisationId)?.version !== access.originVersion) return null
  return current.filter(organisation => versions.get(organisation.id) === organisation.version).map(organisation => organisation.id)
}

export async function searchOwnedOrganisations(pool: Pool, scope: OrganisationScope, selected: ReadonlySet<string>,
  query: WorkspaceSearchQuery, factorConfirmed: boolean, recheckSession: () => Promise<boolean | null>): Promise<OwnedSearchState> {
  const initial = await sharedOwners(pool, scope, factorConfirmed, selected)
  const starting = initial.find(organisation => organisation.id === scope.organisationId)
  if (!starting) return { issue: "unavailable" }

  const sources = initial.filter(organisation => selected.has(organisation.id))
  const results = await Promise.all(sources.map(async organisation => ({
    organisation,
    hits: await searchWorkspace(pool, { ...scope, organisationId: organisation.id }, null, query).catch(() => null),
  })))

  const sessionFactor = await recheckSession()
  if (sessionFactor === null) return { issue: "unavailable" }
  const current = new Map((await sharedOwners(pool, scope, sessionFactor, selected)).map(organisation => [organisation.id, organisation]))
  if (current.get(scope.organisationId)?.version !== starting.version) return { issue: "unavailable" }

  const groups = results.flatMap(({ organisation, hits }) => {
    const verified = current.get(organisation.id)
    if (!hits || !verified || verified.version !== organisation.version) return []
    return [{
      version: verified.version,
      group: {
        organisationId: verified.id, name: verified.name,
        hits: hits.filter(hit => hit.kind === "project" || hit.kind === "contract" || hit.kind === "clause"),
      },
    }]
  })
  if (!groups.length) return { issue: "unavailable" }
  return {
    groups: groups.map(({ group }) => group),
    omitted: groups.length !== selected.size,
    access: {
      originVersion: starting.version,
      sources: groups.map(({ group, version }) => ({ id: group.organisationId, version })),
    },
  }
}
