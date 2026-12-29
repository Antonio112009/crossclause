// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import { identityUnavailable } from "@/server/access-http"
import { getAuthRuntime, readSession } from "@/server/auth"
import { recordDocumentExport } from "@/server/document-export-events"
import { organisationSessionAccess } from "@/server/organisation-two-factor"
import { validUuid } from "@/server/organisations"
import { rationaleMarkdown, readRationaleReport } from "@/server/rationale-report"
import { reportFailure } from "@/server/diagnostics"

const noStore = { "cache-control": "private, no-store" }

function notFound() {
  return Response.json({ error: "not_found" }, { status: 404, headers: noStore })
}

export async function GET(request: Request, { params }: {
  params: Promise<{ organisationId: string; projectId: string; contractId: string; snapshotId: string }>
}) {
  const { organisationId, projectId, contractId, snapshotId } = await params
  if (![organisationId, projectId, contractId, snapshotId].every(validUuid)) return notFound()
  try {
    const auth = getAuthRuntime()
    const session = await readSession(auth, request.headers)
    if (!session) return Response.json({ error: "sign_in_required" }, { status: 401, headers: noStore })
    const access = await organisationSessionAccess(auth, session, organisationId)
    if (access === "unavailable") return notFound()
    if (access === "second-factor") {
      return Response.json({ error: "second_factor_required" }, { status: 403, headers: noStore })
    }
    const pool = auth.applicationPool
    const scope = { organisationId, projectId, contractId, actorId: session.user.id }
    const report = await readRationaleReport(pool, scope, snapshotId)
    if (!report) return notFound()
    const headers = {
      ...noStore,
      "content-type": "text/markdown; charset=utf-8",
      "content-disposition": 'attachment; filename="crossclause-rationale-revision-' + report.snapshot.revision + '.md"',
      "x-content-type-options": "nosniff",
    }
    if (request.method === "HEAD") return new Response(null, { headers })

    const markdown = rationaleMarkdown(report, auth.origin)
    const currentSession = await readSession(auth, request.headers)
    if (!currentSession || currentSession.user.id !== scope.actorId ||
        await organisationSessionAccess(auth, currentSession, organisationId) !== "allowed") return notFound()
    const requestId = randomUUID()
    if (!await recordDocumentExport(pool, scope, report.snapshot, requestId, "rationale-report")) return notFound()
    return new Response(markdown, { headers: { ...headers, "x-request-id": requestId } })
  } catch (error) {
    reportFailure("request", error)
    return identityUnavailable()
  }
}

export const HEAD = GET
