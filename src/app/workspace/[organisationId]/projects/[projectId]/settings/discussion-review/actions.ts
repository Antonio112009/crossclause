// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { getTranslations } from "next-intl/server"
import { writableOrganisationIdentity } from "@/app/_identity"
import { requestDiscussionDeletion, type DiscussionDeletionSelection } from "@/server/discussion-deletion-requests"
import { validUuid } from "@/server/organisations"
import { discussionReviewCursor } from "@/server/project-retention"

export async function confirmDiscussionDeletion(
  organisationId: string, projectId: string, selection: DiscussionDeletionSelection,
  requestId: string, before: string | null, _previous: string | null, form: FormData,
) {
  const t = await getTranslations("discussionRetentionReview")
  if (![organisationId, projectId, requestId].every(validUuid)) return t("unavailable")
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return t("unavailable")
  if (form.get("confirm") !== "yes") return t("confirmationRequired")

  const scope = { organisationId, projectId, actorId: identity.actor.id }
  const result = await requestDiscussionDeletion(identity.runtime.applicationPool, scope, selection, requestId)
    .catch(() => undefined)
  if (result === "unavailable") return t("unavailable")
  if (result !== "recorded") return t("failed")

  const path = `/workspace/${organisationId}/projects/${projectId}/settings/discussion-review`
  revalidatePath(path)
  const cursor = discussionReviewCursor(before)
  redirect(cursor ? path + "?before=" + encodeURIComponent(cursor) : path)
}
