// SPDX-License-Identifier: AGPL-3.0-only
import { workspaceIdentity } from "@/app/_identity"
import { reportFailure } from "@/server/diagnostics"
import { validUuid } from "@/server/organisations"
import { readProjectLinkMap } from "@/server/project-link-map"
import { readProject } from "@/server/projects"

const headers = { "cache-control": "private, no-store" }

export async function GET(_request: Request, { params }: { params: Promise<{ organisationId: string; projectId: string }> }) {
  const { organisationId, projectId } = await params
  if (![organisationId, projectId].every(validUuid)) return new Response(null, { status: 404, headers })
  const identity = await workspaceIdentity(organisationId)
  if (!identity) return new Response(null, { status: 503, headers })
  const pool = identity.runtime.applicationPool
  const scope = { organisationId, projectId, actorId: identity.actor.id }
  try {
    const [project, map] = await Promise.all([readProject(pool, scope, projectId), readProjectLinkMap(pool, scope)])
    return project ? Response.json(map, { headers }) : new Response(null, { status: 404, headers })
  } catch (error) {
    reportFailure("request", error)
    return new Response(null, { status: 503, headers })
  }
}
