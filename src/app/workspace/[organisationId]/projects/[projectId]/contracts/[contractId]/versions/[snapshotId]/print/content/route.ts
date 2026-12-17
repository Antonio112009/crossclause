// SPDX-License-Identifier: AGPL-3.0-only
import { workspaceIdentity } from "@/app/_identity"
import { validUuid } from "@/server/organisations"
import { readClientSnapshot } from "@/server/client-snapshot"
import { printDocumentHeaders as headers, printDocumentResponse } from "@/server/print-response"

export async function GET(_request: Request, { params }: {
  params: Promise<{ organisationId: string; projectId: string; contractId: string; snapshotId: string }>
}) {
  const { organisationId, projectId, contractId, snapshotId } = await params
  if (![organisationId, projectId, contractId, snapshotId].every(validUuid)) return new Response(null, { status: 404, headers })
  const identity = await workspaceIdentity(organisationId)
  if (!identity) return new Response(null, { status: 503, headers })
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }

  try {
    const source = await readClientSnapshot(identity.runtime.applicationPool, scope, snapshotId)
    if (!source) return new Response(null, { status: 404, headers })
    return printDocumentResponse(source.draft, source.letterhead)
  } catch {
    return new Response(null, { status: 503, headers })
  }
}
