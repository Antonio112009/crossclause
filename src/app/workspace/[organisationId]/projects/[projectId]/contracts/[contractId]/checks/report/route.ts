// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import { parseIntegrityRulesVersion } from "@/lib/draft-integrity"
import { identityUnavailable } from "@/server/access-http"
import { organisationSessionAccess } from "@/server/organisation-two-factor"
import { getAuthRuntime, readSession } from "@/server/auth"
import { recordDocumentExport } from "@/server/document-export-events"
import { validUuid } from "@/server/organisations"
import { integrityMarkdown, readSnapshotIntegrity } from "@/server/snapshot-integrity"
import { reportFailure } from "@/server/diagnostics"

export const runtime = "nodejs"

const noStore = { "cache-control": "private, no-store" }

export async function GET(request: Request, { params }: {
  params: Promise<{ organisationId: string; projectId: string; contractId: string }>
}) {
  const { organisationId, projectId, contractId } = await params
  const search = new URL(request.url).searchParams
  const snapshots = search.getAll("snapshot")
  const versions = search.getAll("rules")
  const rulesVersion = parseIntegrityRulesVersion(versions[0])
  if (snapshots.length !== 1 || versions.length > 1 || rulesVersion === null ||
      ![organisationId, projectId, contractId, snapshots[0]].every(validUuid)) {
    return Response.json({ error: "not_found" }, { status: 404, headers: noStore })
  }
  try {
    const auth = getAuthRuntime()
    const session = await readSession(auth, request.headers)
    if (!session) return Response.json({ error: "sign_in_required" }, { status: 401, headers: noStore })
    const access = await organisationSessionAccess(auth, session, organisationId)
    if (access === "unavailable") return Response.json({ error: "not_found" }, { status: 404, headers: noStore })
    if (access === "second-factor") {
      return Response.json({ error: "second_factor_required" }, { status: 403, headers: noStore })
    }
    const scope = { organisationId, projectId, contractId, actorId: session.user.id }
    const pool = auth.applicationPool
    const report = await readSnapshotIntegrity(pool, scope, snapshots[0], { requireExport: true, rulesVersion })
    if (!report) return Response.json({ error: "not_found" }, { status: 404, headers: noStore })
    const headers = {
      ...noStore,
      "content-type": "text/markdown; charset=utf-8",
      "content-disposition": 'attachment; filename="crossclause-integrity-revision-' + report.snapshot.revision + '.md"',
      "x-content-type-options": "nosniff",
    }
    if (request.method === "HEAD") return new Response(null, { headers })

    const markdown = integrityMarkdown(report, auth.origin)
    const currentSession = await readSession(auth, request.headers)
    if (!currentSession || currentSession.user.id !== scope.actorId ||
        await organisationSessionAccess(auth, currentSession, organisationId) !== "allowed") {
      return Response.json({ error: "not_found" }, { status: 404, headers: noStore })
    }
    const requestId = randomUUID()
    if (!await recordDocumentExport(pool, scope, report.snapshot, requestId, "integrity-report")) {
      return Response.json({ error: "not_found" }, { status: 404, headers: noStore })
    }
    return new Response(markdown, { headers: { ...headers, "x-request-id": requestId } })
  } catch (error) {
    reportFailure("request", error)
    return identityUnavailable()
  }
}

export const HEAD = GET
