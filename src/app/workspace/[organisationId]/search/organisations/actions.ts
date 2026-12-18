// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { headers } from "next/headers"
import { writableOrganisationIdentity } from "@/app/_identity"
import type { OwnedSearchState } from "@/lib/owned-workspace-search"
import { parseWorkspaceSearch } from "@/lib/workspace-search"
import { hasConfirmedFactor, readSession } from "@/server/auth"
import { validUuid } from "@/server/organisations"
import { permitsAccountSession } from "@/server/organisation-two-factor"
import { searchOwnedOrganisations } from "@/server/owned-workspace-search"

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
  async function checkSession() {
    const session = await readSession(runtime, request)
    if (!session || session.user.id !== scope.actorId || !permitsAccountSession(session)) return null
    return hasConfirmedFactor(session)
  }

  try {
    const factor = await checkSession()
    if (factor === null) return { issue: "unavailable" }
    return await searchOwnedOrganisations(runtime.applicationPool, scope, selection, query, factor, checkSession)
  } catch {
    return { issue: "unavailable" }
  }
}
