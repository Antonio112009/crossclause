// SPDX-License-Identifier: AGPL-3.0-only
import { workspaceIdentity } from "@/app/_identity"
import { contractRevisionNumber } from "@/lib/contract-links"
import { readClientRevision } from "@/server/client-snapshot"
import { validUuid } from "@/server/organisations"
import { printDocumentHeaders as headers, printDocumentResponse } from "@/server/print-response"

export async function GET(request: Request, { params }: {
  params: Promise<{ organisationId: string; projectId: string; contractId: string }>
}) {
  const { organisationId, projectId, contractId } = await params
  const revision = contractRevisionNumber(new URL(request.url).searchParams.get("revision"))
  if (!revision || ![organisationId, projectId, contractId].every(validUuid)) return new Response(null, { status: 404, headers })
  const identity = await workspaceIdentity(organisationId)
  if (!identity) return new Response(null, { status: 503, headers })

  try {
    const source = await readClientRevision(identity.runtime.applicationPool, {
      organisationId, projectId, contractId, actorId: identity.actor.id,
    }, revision)
    return source ? printDocumentResponse(source.draft, source.letterhead) : new Response(null, { status: 404, headers })
  } catch {
    return new Response(null, { status: 503, headers })
  }
}
