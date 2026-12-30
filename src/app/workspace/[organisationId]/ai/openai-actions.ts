// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { writableOrganisationIdentity } from "@/app/_identity"
import { readOrganisation, validUuid } from "@/server/organisations"
import { checkOpenAiModel } from "@/server/openai"
import { openAiModels } from "@/lib/model-chat"

export async function checkOpenAiConnection(organisationId: string) {
  if (typeof organisationId !== "string" || !validUuid(organisationId)) return null
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return null
  const scope = { organisationId, actorId: identity.actor.id }
  const organisation = await readOrganisation(identity.runtime.applicationPool, scope).catch(() => null)
  if (organisation?.role !== "owner") return null
  return Promise.all(openAiModels.map(model => checkOpenAiModel(model)))
}
