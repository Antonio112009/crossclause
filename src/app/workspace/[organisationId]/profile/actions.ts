// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { headers } from "next/headers"
import { workspaceIdentity } from "@/app/_identity"
import { companiesHouseKey, lookupCompaniesHouseProfile, type CompaniesHouseLookup } from "@/server/companies-house"
import { readOrganisation, validUuid } from "@/server/organisations"

export async function lookupOrganisationCompany(organisationId: string, _previous: CompaniesHouseLookup,
  form: FormData): Promise<CompaniesHouseLookup> {
  const identity = await workspaceIdentity()
  if (!identity || !validUuid(organisationId) || (await headers()).get("origin") !== identity.runtime.origin) {
    return { match: null, error: "Could not verify this lookup." }
  }
  const scope = { organisationId, actorId: identity.actor.id }
  const pool = identity.runtime.applicationPool
  const owner = () => readOrganisation(pool, scope).then(organisation => organisation?.role === "owner").catch(() => false)
  if (!await owner()) return { match: null, error: "This company profile is unavailable." }
  const key = companiesHouseKey()
  if (!key) return { match: null, error: "Companies House lookup is unavailable for this installation." }

  const result = await lookupCompaniesHouseProfile(form.get("registrationNumber"), key)
  return result.match && !await owner() ? { match: null, error: "This company profile is unavailable." } : result
}
