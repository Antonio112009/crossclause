// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { redirect } from "next/navigation"
import { writableOrganisationIdentity } from "@/app/_identity"
import { parseLetterhead } from "@/lib/letterheads"
import { validUuid } from "@/server/organisations"
import { saveLetterhead } from "@/server/letterheads"

export async function saveOrganisationLetterhead(organisationId: string, id: string, base: number, requestId: string,
  _previous: string | null, form: FormData) {
  const details = parseLetterhead({
    name: form.get("name"), paper: form.get("paper"), margin: form.get("margin"),
    typeface: form.get("typeface"), colour: form.get("colour"), heading: form.get("heading"),
    cover: form.get("cover") === "on", footer: form.get("footer") ?? undefined,
    watermark: form.get("watermark") ?? undefined,
  })
  if (!details) return "Enter a name, choose margins between 15 and 35 mm, and use a dark heading colour."
  if (![organisationId, id, requestId].every(validUuid)) return "Could not save this letterhead."
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return "Your session has ended. Sign in again to save."
  const scope = { organisationId, actorId: identity.actor.id }
  const outcome = await saveLetterhead(identity.runtime.applicationPool, scope, { id, base, requestId, details }).catch(() => "unavailable")
  if (outcome === "conflict") return "A newer version may exist. Keep your choices and reopen the current letterhead before saving again."
  if (outcome === "unavailable") return "Could not save this letterhead. Check your workspace access and try again."
  if (outcome === "unchanged") return "These settings match the saved version."
  redirect('/workspace/' + organisationId + '/letterheads?letterhead=' + id)
}
