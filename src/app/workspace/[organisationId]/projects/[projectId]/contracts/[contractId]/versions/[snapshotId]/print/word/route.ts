// SPDX-License-Identifier: AGPL-3.0-only
import { workspaceIdentity } from "@/app/_identity"
import { writeDraftDocx } from "@/lib/docx"
import { readClientSnapshot } from "@/server/client-snapshot"
import { validUuid } from "@/server/organisations"

const headers = { "cache-control": "private, no-store", "x-content-type-options": "nosniff" }

export async function GET(_request: Request, { params }: {
  params: Promise<{ organisationId: string; projectId: string; contractId: string; snapshotId: string }>
}) {
  const { organisationId, projectId, contractId, snapshotId } = await params
  if (![organisationId, projectId, contractId, snapshotId].every(validUuid)) return new Response(null, { status: 404, headers })
  const identity = await workspaceIdentity()
  if (!identity) return new Response(null, { status: 503, headers })
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }

  try {
    const source = await readClientSnapshot(identity.runtime.applicationPool, scope, snapshotId)
    if (!source) return new Response(null, { status: 404, headers })
    const archive = await writeDraftDocx(source.draft)
    return new Response(archive, {
      headers: {
        ...headers,
        "content-type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "content-disposition": 'attachment; filename="crossclause-draft-revision-' + source.snapshot.revision + '.docx"',
      },
    })
  } catch {
    return new Response(null, { status: 503, headers })
  }
}
