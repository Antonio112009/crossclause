// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { headers } from "next/headers"
import { getTranslations } from "next-intl/server"
import { revalidatePath } from "next/cache"
import { workspaceIdentity } from "@/app/_identity"
import { readOrganisation, validUuid } from "@/server/organisations"
import { updateOrganisationTwoFactor } from "@/server/organisation-two-factor"

export async function saveOrganisationTwoFactor(organisationId: string, version: number,
  _previous: string | null, form: FormData) {
  const t = await getTranslations("organisationSecurity")
  if (!validUuid(organisationId) || !Number.isInteger(version) || version < 1) return t("unavailable")
  const identity = await workspaceIdentity(organisationId)
  if (!identity?.factorConfirmed || (await headers()).get("origin") !== identity.runtime.origin) return t("verifyFirst")
  const pool = identity.runtime.applicationPool
  const scope = { organisationId, actorId: identity.actor.id }
  const organisation = await readOrganisation(pool, scope).catch(() => undefined)
  if (organisation?.role !== "owner") return t("unavailable")
  const choice = form.get("requireTwoFactor")
  if (choice !== "on" && choice !== "off") return t("invalid")
  const saved = await updateOrganisationTwoFactor(pool, scope, version, choice === "on").catch(() => undefined)
  if (saved === undefined) return t("unavailable")
  if (!saved) return t("reopen")
  revalidatePath("/workspace")
  revalidatePath(`/workspace/${organisationId}/security`)
  return null
}
