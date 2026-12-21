// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { revalidatePath } from "next/cache"
import { writableOrganisationIdentity } from "@/app/_identity"
import { changeCompanyBankAccess, saveCompanyBankDetails, type BankDetailsPermission } from "@/server/company-bank-details"
import { validUuid } from "@/server/organisations"

type SaveError = "stale" | "invalid" | "unavailable"

export async function saveBankDetails(
  organisationId: string, base: number, requestId: string, _previous: SaveError | null, form: FormData,
): Promise<SaveError | null> {
  const identity = validUuid(organisationId) ? await writableOrganisationIdentity(organisationId) : null
  if (!identity?.factorConfirmed) return "unavailable"
  const result = await saveCompanyBankDetails(identity.runtime.applicationPool, { organisationId, actorId: identity.actor.id },
    { base, requestId, instructions: form.get("instructions") }).catch(() => "unavailable" as const)
  if (result !== "saved") return result
  revalidatePath(`/workspace/${organisationId}/bank-details`)
  return null
}

export async function saveBankAccess(
  organisationId: string, id: string, membership: string, event: string, allowed: boolean, permission: BankDetailsPermission, requestId: string,
  _previous: "failed" | null,
): Promise<"failed" | null> {
  const identity = validUuid(organisationId) ? await writableOrganisationIdentity(organisationId) : null
  if (!identity?.factorConfirmed) return "failed"
  const saved = await changeCompanyBankAccess(identity.runtime.applicationPool, { organisationId, actorId: identity.actor.id },
    { id, membership, event, allowed, permission, requestId }).catch(() => false)
  if (!saved) return "failed"
  revalidatePath(`/workspace/${organisationId}/bank-details`)
  return null
}
