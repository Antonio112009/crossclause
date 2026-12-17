// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { pageIdentity } from "@/app/_identity"
import { hasConfirmedFactor } from "@/server/auth"
import { contractTitle, contractTitleLimit, createContract, saveContract } from "@/server/contracts"
import { validUuid } from "@/server/organisations"
import type { DraftSave } from "@/lib/draft-save"

async function writeIdentity() {
  const identity = await pageIdentity()
  if (!identity?.session || !hasConfirmedFactor(identity.session) || (await headers()).get("origin") !== identity.runtime.origin) return null
  return { runtime: identity.runtime, actor: identity.session.user }
}

export async function addContract(organisationId: string, projectId: string, requestId: string, _previous: string | null, form: FormData) {
  if (![organisationId, projectId, requestId].every(validUuid)) return "This project is unavailable."
  const identity = await writeIdentity()
  if (!identity) return "Could not verify this request."
  const title = contractTitle(form.get("name"))
  if (!title) return `Enter a contract title of up to ${contractTitleLimit} characters.`

  const contract = await createContract(identity.runtime.applicationPool, {
    organisationId, projectId, contractId: requestId, actorId: identity.actor.id,
  }, title).catch(() => undefined)
  if (contract === undefined) return "Could not create the draft. Try again."
  if (!contract) return "This draft could not be created for this project."
  redirect(`/workspace/${organisationId}/projects/${projectId}/contracts/${contract.id}`)
}

export async function writeContract(organisationId: string, projectId: string, contractId: string, input: DraftSave) {
  if (![organisationId, projectId, contractId].every(validUuid)) return { status: "unavailable" } as const
  const identity = await writeIdentity()
  if (!identity) return { status: "unavailable" } as const
  try {
    const result = await saveContract(identity.runtime.applicationPool, {
      organisationId, projectId, contractId, actorId: identity.actor.id,
    }, input)
    if (result.status !== "saved") return result
    return { ...result, savedAt: result.savedAt.toISOString() }
  } catch {
    return { status: "retry" } as const
  }
}
