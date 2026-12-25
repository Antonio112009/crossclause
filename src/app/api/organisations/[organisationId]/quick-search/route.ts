// SPDX-License-Identifier: AGPL-3.0-only
import { quickSearchQueryLimit } from "@/lib/quick-search"
import { identityUnavailable } from "@/server/access-http"
import { getAuthRuntime, readSession } from "@/server/auth"
import { reportFailure } from "@/server/diagnostics"
import { organisationSessionAccess } from "@/server/organisation-two-factor"
import { readOrganisation, validUuid } from "@/server/organisations"
import { quickSearch } from "@/server/quick-search"

export const runtime = "nodejs"

const headers = { "cache-control": "private, no-store", "x-content-type-options": "nosniff" }

// The query travels in a header, so that contract titles stay out of addresses and access logs.
export async function GET(request: Request, context: { params: Promise<{ organisationId: string }> }) {
  const { organisationId } = await context.params
  if (!validUuid(organisationId)) return Response.json({ error: "not_found" }, { status: 404, headers })
  try {
    const runtime = getAuthRuntime()
    const session = await readSession(runtime, request.headers)
    if (!session) return Response.json({ error: "sign_in_required" }, { status: 401, headers })
    const access = await organisationSessionAccess(runtime, session, organisationId)
    if (access === "second-factor") return Response.json({ error: "second_factor_required" }, { status: 403, headers })
    if (access !== "allowed") return Response.json({ error: "not_found" }, { status: 404, headers })
    const scope = { organisationId, actorId: session.user.id }
    if (!await readOrganisation(runtime.applicationPool, scope)) {
      return Response.json({ error: "not_found" }, { status: 404, headers })
    }
    const query = readQuery(request.headers.get("x-quick-search"))
    if (query === null) return Response.json({ error: "invalid_query" }, { status: 400, headers })
    const project = new URL(request.url).searchParams.get("project")
    if (project !== null && !validUuid(project)) return Response.json({ error: "invalid_query" }, { status: 400, headers })
    return Response.json(await quickSearch(runtime.applicationPool, scope, query, project), { headers })
  } catch (error) {
    reportFailure("request", error)
    return identityUnavailable()
  }
}

function readQuery(value: string | null) {
  try {
    const query = decodeURIComponent(value ?? "")
    return query.length <= quickSearchQueryLimit && !query.includes("\0") ? query : null
  } catch {
    return null
  }
}
