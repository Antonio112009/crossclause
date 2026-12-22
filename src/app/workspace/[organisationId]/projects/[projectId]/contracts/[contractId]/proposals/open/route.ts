// SPDX-License-Identifier: AGPL-3.0-only
import { workspaceIdentity } from "@/app/_identity"
import { isClauseId } from "@/lib/contract"
import { contractRevisionNumber } from "@/lib/contract-links"
import { readOpenClauseProposals } from "@/server/clause-proposals"
import { validUuid } from "@/server/organisations"
import { reportFailure } from "@/server/diagnostics"

const headers = { "cache-control": "private, no-store" }

export async function GET(request: Request, { params }: {
  params: Promise<{ organisationId: string; projectId: string; contractId: string }>
}) {
  const { organisationId, projectId, contractId } = await params
  const query = new URL(request.url).searchParams
  const clause = query.get("clause")
  const revision = contractRevisionNumber(query.get("revision"))
  const before = contractRevisionNumber(query.get("before"))
  if (![organisationId, projectId, contractId].every(validUuid) || !isClauseId(clause) || !revision ||
    (query.has("before") && !before)) return new Response(null, { status: 404, headers })

  const identity = await workspaceIdentity(organisationId)
  if (!identity) return new Response(null, { status: 503, headers })
  try {
    const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
    const result = await readOpenClauseProposals(identity.runtime.applicationPool, scope, { clause, revision, before })
    return result ? Response.json(result, { headers }) : new Response(null, { status: 404, headers })
  } catch (error) {
    reportFailure("request", error)
    return new Response(null, { status: 503, headers })
  }
}
