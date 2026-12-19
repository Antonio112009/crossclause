// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { getTranslations } from "next-intl/server"
import { writableOrganisationIdentity } from "@/app/_identity"
import { parseProjectTemplateOutline } from "@/lib/project-template-outlines"
import { validUuid } from "@/server/organisations"
import { publishProjectTemplateVersion } from "@/server/project-templates"

export async function publishProjectOutline(organisationId: string, projectId: string, templateId: string,
  base: number, availabilityVersion: number, requestId: string, _previous: string | null, form: FormData) {
  const t = await getTranslations("projectTemplateVersion")
  if (![organisationId, projectId, templateId, requestId].every(validUuid)) return t("unavailable")
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return t("unverified")
  const outline = parseProjectTemplateOutline(form.get("name"), form.get("purpose"), form.get("headings"),
    form.getAll("requiredField"), form.getAll("requiredSection"))
  if (!outline) return t("invalidOutline")
  const result = await publishProjectTemplateVersion(identity.runtime.applicationPool, {
    organisationId, projectId, actorId: identity.actor.id,
  }, { id: templateId, version: base }, { requestId, availabilityVersion, outline }).catch(() => undefined)
  if (result === "conflict") return t("conflict")
  if (typeof result !== "number") return t("unavailable")
  const library = "/workspace/" + organisationId + "/projects/" + projectId + "/templates/project"
  revalidatePath(library)
  redirect(library + "?" + new URLSearchParams({ template: templateId, version: String(result) }))
}
