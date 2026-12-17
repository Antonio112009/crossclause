// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { pageIdentity } from "@/app/_identity"
import { hasConfirmedFactor } from "@/server/auth"
import { contractTitle, contractTitleLimit, createContract, saveContract } from "@/server/contracts"
import { validUuid } from "@/server/organisations"
import { projectName, projectNameLimit, renameProject } from "@/server/projects"
import type { DraftSave } from "@/lib/draft-save"

async function writeIdentity() {
  const identity = await pageIdentity()
  if (!identity?.session || !hasConfirmedFactor(identity.session) || (await headers()).get("origin") !== identity.runtime.origin) return null
  return { runtime: identity.runtime, actor: identity.session.user }
}

export async function saveProjectName(organisationId: string, projectId: string, version: number,
  _previous: string | null, form: FormData) {
  if (![organisationId, projectId].every(validUuid)) return "This project is unavailable."
  const identity = await writeIdentity()
  if (!identity) return "Could not verify this request."
  const name = projectName(form.get("name"))
  if (!name) return `Enter a project name of up to ${projectNameLimit} characters.`

  const renamed = await renameProject(identity.runtime.applicationPool, {
    organisationId, projectId, actorId: identity.actor.id,
  }, version, name).catch(() => undefined)
  if (renamed === "conflict") return "The project changed. Reload the page before renaming it."
  if (renamed === "unavailable") return "This project is unavailable."
  if (!renamed) return "Could not rename the project. Try again."
  redirect(`/workspace/${organisationId}/projects/${projectId}`)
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
    if (result.status === "saved") return { ...result, savedAt: result.savedAt.toISOString() }
    if (result.status === "conflict") return {
      ...result,
      current: result.current && { ...result.current, savedAt: result.current.savedAt.toISOString() },
    }
    return result
  } catch {
    return { status: "retry" } as const
  }
}
