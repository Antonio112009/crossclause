// SPDX-License-Identifier: AGPL-3.0-only
import { workspaceIdentity } from "@/app/_identity"
import { validUuid } from "@/server/organisations"
import { listInsertableCompanyDetails } from "@/server/company-profile"
import { reportFailure } from "@/server/diagnostics"

const headers = { "cache-control": "private, no-store" }

export async function GET(request: Request, { params }: {
  params: Promise<{ organisationId: string; projectId: string; contractId: string }>
}) {
  const { organisationId, projectId, contractId } = await params
  if (![organisationId, projectId, contractId].every(validUuid)) return new Response(null, { status: 404, headers })
  const identity = await workspaceIdentity(organisationId)
  if (!identity) return new Response(null, { status: 503, headers })

  try {
    const include = new URL(request.url).searchParams.get("include")
    const selection = include === "registration" || include === "details" || include === "payment" ? include : "names"
    const options = await listInsertableCompanyDetails(identity.runtime.applicationPool, {
      organisationId, projectId, contractId, actorId: identity.actor.id,
    }, selection)
    return options ? Response.json(options, { headers }) : new Response(null, { status: 404, headers })
  } catch (error) {
    reportFailure("request", error)
    return new Response(null, { status: 503, headers })
  }
}
