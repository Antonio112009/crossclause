// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { workspaceIdentity } from "@/app/_identity"
import { createOrganisation, organisationName, organisationNameLimit, validUuid } from "@/server/organisations"

export async function addOrganisation(requestId: string, _previous: string | null, form: FormData) {
  if (!validUuid(requestId)) return "Could not verify this request."
  const identity = await workspaceIdentity()
  if (!identity || (await headers()).get("origin") !== identity.runtime.origin) {
    return "Could not verify this request."
  }
  const name = organisationName(form.get("name"))
  if (!name) return `Enter an organisation name of up to ${organisationNameLimit} characters.`

  const organisation = await createOrganisation(identity.runtime.applicationPool, {
    organisationId: requestId, actorId: identity.actor.id,
  }, name).catch(() => null)
  if (!organisation) return "Could not create the organisation. Try again."
  redirect(`/workspace/${organisation.id}`)
}
