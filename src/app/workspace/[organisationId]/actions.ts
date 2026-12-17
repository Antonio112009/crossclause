// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { headers } from "next/headers"
import { redirect } from "next/navigation"
import { workspaceIdentity } from "@/app/_identity"
import { validUuid } from "@/server/organisations"
import { createProject, projectName, projectNameLimit } from "@/server/projects"

export async function addProject(organisationId: string, requestId: string, _previous: string | null, form: FormData) {
  if (!validUuid(organisationId) || !validUuid(requestId)) return "This organisation is unavailable."
  const identity = await workspaceIdentity()
  if (!identity || (await headers()).get("origin") !== identity.runtime.origin) {
    return "Could not verify this request."
  }
  const title = projectName(form.get("name"))
  if (!title) return `Enter a project name of up to ${projectNameLimit} characters.`

  const project = await createProject(identity.runtime.applicationPool, {
    organisationId, actorId: identity.actor.id,
  }, requestId, title).catch(() => undefined)
  if (project === undefined) return "Could not create the project. Try again."
  if (!project) return "This project could not be created for this organisation."
  redirect(`/workspace/${organisationId}/projects/${project.id}`)
}
