// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { getTranslations } from "next-intl/server"
import { writableOrganisationIdentity } from "@/app/_identity"
import { integrityDeletionCursor, requestIntegrityDeletion, type IntegrityDeletionSelection } from "@/server/integrity-deletion-requests"
import { validUuid } from "@/server/organisations"

export async function confirmIntegrityDeletion(organisationId: string, projectId: string, selection: IntegrityDeletionSelection,
  requestId: string, after: string | undefined, _previous: string | null, form: FormData) {
  const t = await getTranslations("integrityDeletion")
  if (![organisationId, projectId, requestId].every(validUuid)) return t("unavailable")
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return t("unavailable")
  if (form.get("confirm") !== "yes") return t("confirmationRequired")
  const scope = { organisationId, projectId, actorId: identity.actor.id }
  const result = await requestIntegrityDeletion(identity.runtime.applicationPool, scope, selection, requestId)
    .catch(() => undefined)
  if (result === "unavailable") return t("unavailable")
  if (result !== "recorded") return t("failed")

  const path = `/workspace/${organisationId}/projects/${projectId}/settings/check-deletions`
  revalidatePath(path)
  redirect(after && integrityDeletionCursor(after) ? path + "?after=" + encodeURIComponent(after) : path)
}
