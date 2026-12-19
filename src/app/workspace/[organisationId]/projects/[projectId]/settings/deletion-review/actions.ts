// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { getTranslations } from "next-intl/server"
import { writableOrganisationIdentity } from "@/app/_identity"
import { validUuid } from "@/server/organisations"
import { requestArchivedProjectDeletion, type ProjectDeletionSelection } from "@/server/projects"

export async function confirmArchivedProjectDeletion(
  organisationId: string, projectId: string, selection: ProjectDeletionSelection,
  requestId: string, _previous: string | null, form: FormData,
) {
  const t = await getTranslations("projectDeletionReview")
  if (![organisationId, projectId, requestId].every(validUuid)) return t("unavailable")
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return t("unavailable")
  if (form.get("confirm") !== "yes") return t("confirmationRequired")

  const scope = { organisationId, projectId, actorId: identity.actor.id }
  const result = await requestArchivedProjectDeletion(identity.runtime.applicationPool, scope, selection, requestId)
    .catch(() => undefined)
  if (result === "unavailable") return t("reviewChanged")
  if (result !== "recorded") return t("confirmationFailed")

  const path = `/workspace/${organisationId}/projects/${projectId}/settings/deletion-review`
  revalidatePath(path)
  redirect(path)
}
