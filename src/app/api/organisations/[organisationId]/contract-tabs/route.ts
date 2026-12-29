// SPDX-License-Identifier: AGPL-3.0-only
import { identityUnavailable } from "@/server/access-http"
import { getAuthRuntime, readSession } from "@/server/auth"
import { organisationSessionAccess } from "@/server/organisation-two-factor"
import { readVisibleContractTabs } from "@/server/contract-tabs"
import { reportFailure } from "@/server/diagnostics"
import { readOrganisation, validUuid } from "@/server/organisations"
import { contractTabLimit, readContractTab } from "@/lib/contract-tabs"

export const runtime = "nodejs"

const headers = { "cache-control": "private, no-store" }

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

    const names = new URL(request.url).searchParams.getAll("tab")
    if (names.length > contractTabLimit) return Response.json({ error: "invalid_tabs" }, { status: 400, headers })
    const targets = names.map(name => readContractTab(name, organisationId))
    if (targets.some(target => target === null)) {
      return Response.json({ error: "invalid_tabs" }, { status: 400, headers })
    }
    const unique = new Map(targets.flatMap(target => target ? [[target.href, target]] : []))
    const tabs = await readVisibleContractTabs(runtime.applicationPool, scope, [...unique.values()])
    return Response.json({ tabs }, { headers })
  } catch (error) {
    reportFailure("request", error)
    return identityUnavailable()
  }
}
