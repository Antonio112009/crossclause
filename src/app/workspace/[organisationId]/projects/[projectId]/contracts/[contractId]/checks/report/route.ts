// SPDX-License-Identifier: AGPL-3.0-only
import { identityUnavailable } from "@/server/access-http"
import { organisationSessionAccess } from "@/server/organisation-two-factor"
import { getAuthRuntime, readSession } from "@/server/auth"
import { validUuid } from "@/server/organisations"
import { integrityMarkdown, readSnapshotIntegrity } from "@/server/snapshot-integrity"

export const runtime = "nodejs"

const noStore = { "cache-control": "private, no-store" }

export async function GET(request: Request, { params }: {
  params: Promise<{ organisationId: string; projectId: string; contractId: string }>
}) {
  const { organisationId, projectId, contractId } = await params
  const snapshots = new URL(request.url).searchParams.getAll("snapshot")
  if (snapshots.length !== 1 || ![organisationId, projectId, contractId, snapshots[0]].every(validUuid)) {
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
    const report = await readSnapshotIntegrity(auth.applicationPool, {
      organisationId, projectId, contractId, actorId: session.user.id,
    }, snapshots[0], { requireExport: true })
    if (!report) return Response.json({ error: "not_found" }, { status: 404, headers: noStore })
    return new Response(integrityMarkdown(report, auth.origin), {
      headers: {
        ...noStore,
        "content-type": "text/markdown; charset=utf-8",
        "content-disposition": 'attachment; filename="crossclause-integrity-revision-' + report.snapshot.revision + '.md"',
        "x-content-type-options": "nosniff",
      },
    })
  } catch {
    return identityUnavailable()
  }
}
