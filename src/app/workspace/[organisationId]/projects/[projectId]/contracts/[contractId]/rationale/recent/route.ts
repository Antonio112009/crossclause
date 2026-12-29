// SPDX-License-Identifier: AGPL-3.0-only
import { workspaceIdentity } from "@/app/_identity"
import type { RecentRationale } from "@/lib/clause-rationale"
import { isClauseId } from "@/lib/contract"
import { contractRevisionNumber } from "@/lib/contract-links"
import { readClauseRationale } from "@/server/clause-rationale"
import { reportFailure } from "@/server/diagnostics"
import { validUuid } from "@/server/organisations"

const headers = { "cache-control": "private, no-store" }
const recentLimit = 3

export async function GET(request: Request, { params }: {
  params: Promise<{ organisationId: string; projectId: string; contractId: string }>
}) {
  const { organisationId, projectId, contractId } = await params
  const query = new URL(request.url).searchParams
  const clause = query.get("clause")
  const revision = contractRevisionNumber(query.get("revision"))
  if (![organisationId, projectId, contractId].every(validUuid) || !isClauseId(clause) || !revision) {
    return new Response(null, { status: 404, headers })
  }

  const identity = await workspaceIdentity(organisationId)
  if (!identity) return new Response(null, { status: 503, headers })
  try {
    const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
    const detail = await readClauseRationale(identity.runtime.applicationPool, scope, { clause, revision, limit: recentLimit })
    if (!detail) return new Response(null, { status: 404, headers })
    const recent: RecentRationale = {
      missing: detail.missing,
      entries: detail.entries.map(({ id, revision, outcome, reason, author, recordedAt, replaced }) =>
        ({ id, revision, outcome, reason, author, recordedAt: recordedAt.toISOString(), replaced })),
    }
    return Response.json(recent, { headers })
  } catch (error) {
    reportFailure("request", error)
    return new Response(null, { status: 503, headers })
  }
}
