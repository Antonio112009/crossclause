// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { headers } from "next/headers"
import { writableOrganisationIdentity } from "@/app/_identity"
import type { OwnedSearchAccess, OwnedSearchState } from "@/lib/owned-workspace-search"
import { parseWorkspaceSearch } from "@/lib/workspace-search"
import { hasConfirmedFactor, readSession, type AuthRuntime } from "@/server/auth"
import { validUuid } from "@/server/organisations"
import { permitsAccountSession } from "@/server/organisation-two-factor"
import { recheckOwnedSearchAccess, searchOwnedOrganisations } from "@/server/owned-workspace-search"

async function sessionFactor(runtime: AuthRuntime, actorId: string, request: Headers) {
  const session = await readSession(runtime, request)
  if (!session || session.user.id !== actorId || !permitsAccountSession(session)) return null
  return hasConfirmedFactor(session)
}

export async function searchAcrossOwnOrganisations(organisationId: string, form: FormData): Promise<OwnedSearchState> {
  if (!validUuid(organisationId)) return { issue: "unavailable" }
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return { issue: "unavailable" }
  const query = parseWorkspaceSearch(form.get("query"))
  if (!query) return { issue: "invalidQuery" }
  const candidates = form.getAll("organisations")
  if (!candidates.every(value => typeof value === "string" && validUuid(value))) return { issue: "invalidSelection" }
  const selection = new Set(candidates.map(value => String(value).toLowerCase()))
  if (selection.size < 2) return { issue: "invalidSelection" }

  const scope = { organisationId: organisationId.toLowerCase(), actorId: identity.actor.id }
  const request = await headers()
  const { runtime } = identity
  const checkSession = () => sessionFactor(runtime, scope.actorId, request)

  try {
    const factor = await checkSession()
    if (factor === null) return { issue: "unavailable" }
    return await searchOwnedOrganisations(runtime.applicationPool, scope, selection, query, factor, checkSession)
  } catch {
    return { issue: "unavailable" }
  }
}

function isPolicyVersion(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= 2_147_483_647
}

function parseOwnedSearchAccess(value: unknown): OwnedSearchAccess | null {
  if (!value || typeof value !== "object") return null
  const { originVersion, sources } = value as Partial<OwnedSearchAccess>
  if (!isPolicyVersion(originVersion) || !Array.isArray(sources) || !sources.length ||
    !sources.every(source => typeof source?.id === "string" && validUuid(source.id) && isPolicyVersion(source.version))) return null
  return { originVersion, sources }
}

export async function recheckSearchAcrossOwnOrganisations(organisationId: string, value: unknown): Promise<string[] | null> {
  const access = parseOwnedSearchAccess(value)
  if (!access || !validUuid(organisationId)) return null
  const originId = organisationId.toLowerCase()
  const identity = await writableOrganisationIdentity(originId)
  if (!identity) return null

  try {
    const request = await headers()
    const { runtime, actor } = identity
    const factor = await sessionFactor(runtime, actor.id, request)
    if (factor === null) return null
    const permitted = await recheckOwnedSearchAccess(runtime.applicationPool, { organisationId: originId, actorId: actor.id }, access, factor)
    return await sessionFactor(runtime, actor.id, request) === factor ? permitted : null
  } catch {
    return null
  }
}
