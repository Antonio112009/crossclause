// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { redirect } from "next/navigation"
import { getTranslations } from "next-intl/server"
import { writableOrganisationIdentity } from "@/app/_identity"
import { parseLetterhead } from "@/lib/letterheads"
import { validUuid } from "@/server/organisations"
import { saveLetterhead } from "@/server/letterheads"

export async function saveOrganisationLetterhead(organisationId: string, id: string, base: number, requestId: string,
  _previous: string | null, form: FormData) {
  const t = await getTranslations("letterheadDesigner.errors")
  const details = parseLetterhead({
    name: form.get("name"), paper: form.get("paper"), margin: form.get("margin"),
    typeface: form.get("typeface"), bodyFontSize: form.get("bodyFontSize") ?? undefined, colour: form.get("colour"), heading: form.get("heading"),
    cover: form.get("cover") === "on", contents: form.get("contents") === "on", footer: form.get("footer") ?? undefined,
    watermark: form.get("watermark") ?? undefined, runningHeader: form.get("runningHeader") ?? undefined,
    logoAlignment: form.get("logoAlignment") ?? undefined,
    listIndent: form.get("listIndent") ?? undefined, footnoteFontSize: form.get("footnoteFontSize") ?? undefined,
  })
  if (!details) return t("invalidSettings")
  if (![organisationId, id, requestId].every(validUuid)) return t("invalidTarget")
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return t("sessionEnded")
  const scope = { organisationId, actorId: identity.actor.id }
  const file = form.get("logo")
  const logo = file instanceof File && file.size > 0 ? file : form.get("removeLogo") === "on" ? null : undefined
  const outcome = await saveLetterhead(identity.runtime.applicationPool, scope, { id, base, requestId, details, logo })
    .catch(() => "unavailable")
  if (outcome === "invalidLogo") return t("invalidLogo")
  if (outcome === "conflict") return t("conflict")
  if (outcome === "unavailable") return t("unavailable")
  if (outcome === "unchanged") return t("unchanged")
  redirect('/workspace/' + organisationId + '/letterheads?letterhead=' + id)
}
