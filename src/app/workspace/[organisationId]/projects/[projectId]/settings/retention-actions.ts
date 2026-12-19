// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { getTranslations } from "next-intl/server"
import { writableOrganisationIdentity } from "@/app/_identity"
import { parseProjectRetention, projectRetentionMaxDays } from "@/lib/project-retention"
import { validUuid } from "@/server/organisations"
import { saveProjectRetention } from "@/server/project-retention"

export async function saveRetentionPeriods(organisationId: string, projectId: string, base: number,
  requestId: string, _previous: string | null, form: FormData) {
  const t = await getTranslations("projectRetention")
  if (![organisationId, projectId, requestId].every(validUuid)) return t("unavailable")
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return t("unavailable")
  const periods = parseProjectRetention(form)
  if (!periods) return t("invalid", { max: projectRetentionMaxDays })
  const scope = { organisationId, projectId, actorId: identity.actor.id }
  const result = await saveProjectRetention(identity.runtime.applicationPool, scope, { base, requestId, periods })
    .catch(() => undefined)
  if (result === "conflict") return t("conflict")
  if (result === "unavailable") return t("unavailable")
  if (result === "invalid") return t("invalid", { max: projectRetentionMaxDays })
  if (result === "unchanged") return null
  if (result !== "saved") return t("failed")

  const path = `/workspace/${organisationId}/projects/${projectId}/settings`
  revalidatePath(path)
  redirect(path + "#project-retention-title")
}
