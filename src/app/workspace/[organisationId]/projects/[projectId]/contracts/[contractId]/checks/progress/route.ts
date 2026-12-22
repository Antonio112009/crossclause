// SPDX-License-Identifier: AGPL-3.0-only
import { identityUnavailable } from "@/server/access-http"
import { getAuthRuntime, readSession } from "@/server/auth"
import { integrityRunHistoryLimit, integrityRunProgressChanged, isPendingIntegrityRun } from "@/server/integrity-runs"
import { organisationSessionAccess } from "@/server/organisation-two-factor"
import { validUuid } from "@/server/organisations"
import { reportFailure } from "@/server/diagnostics"

export const runtime = "nodejs"

const privateStatus = { "cache-control": "private, no-store" }

export async function GET(request: Request, { params }: {
  params: Promise<{ organisationId: string; projectId: string; contractId: string }>
}) {
  const { organisationId, projectId, contractId } = await params
  const search = new URL(request.url).searchParams
  const snapshots = search.getAll("snapshot")
  const runs = search.getAll("run")
  const notFound = () => Response.json({ error: "not_found" }, { status: 404, headers: privateStatus })
  if (snapshots.length !== 1 || ![organisationId, projectId, contractId, snapshots[0]].every(validUuid) ||
    !runs.length || runs.length > integrityRunHistoryLimit) return notFound()
  const expected = new Map<string, string>()
  for (const run of runs) {
    const [id, status, extra] = run.toLowerCase().split(":")
    if (!validUuid(id) || !isPendingIntegrityRun(status) || extra !== undefined || expected.has(id)) return notFound()
    expected.set(id, status)
  }

  try {
    const auth = getAuthRuntime()
    const session = await readSession(auth, request.headers)
    if (!session) return Response.json({ error: "sign_in_required" }, { status: 401, headers: privateStatus })
    const access = await organisationSessionAccess(auth, session, organisationId)
    if (access === "unavailable") return notFound()
    if (access === "second-factor") {
      return Response.json({ error: "second_factor_required" }, { status: 403, headers: privateStatus })
    }
    const scope = { organisationId, projectId, contractId, actorId: session.user.id }
    const changed = await integrityRunProgressChanged(auth.applicationPool, scope, snapshots[0], expected)
    return changed === null ? notFound() : Response.json({ changed }, { headers: privateStatus })
  } catch (error) {
    reportFailure("request", error)
    return identityUnavailable()
  }
}
