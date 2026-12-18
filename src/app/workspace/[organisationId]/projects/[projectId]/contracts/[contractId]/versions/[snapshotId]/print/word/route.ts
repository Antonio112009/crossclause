// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import { workspaceIdentity } from "@/app/_identity"
import { writeDraftDocx } from "@/lib/docx"
import { readClientSnapshot } from "@/server/client-snapshot"
import { resolveClientLogo } from "@/server/letterhead-logo"
import { validUuid } from "@/server/organisations"
import { recordDocumentExport } from "@/server/document-export-events"

const headers = { "cache-control": "private, no-store", "x-content-type-options": "nosniff" }

export async function GET(request: Request, { params }: {
  params: Promise<{ organisationId: string; projectId: string; contractId: string; snapshotId: string }>
}) {
  const { organisationId, projectId, contractId, snapshotId } = await params
  if (![organisationId, projectId, contractId, snapshotId].every(validUuid)) return new Response(null, { status: 404, headers })
  const identity = await workspaceIdentity(organisationId)
  if (!identity) return new Response(null, { status: 503, headers })
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }

  try {
    const pool = identity.runtime.applicationPool
    const source = await readClientSnapshot(pool, scope, snapshotId)
    if (!source) return new Response(null, { status: 404, headers })
    const downloadHeaders = {
      ...headers,
      "content-type": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
      "content-disposition": 'attachment; filename="crossclause-draft-revision-' + source.snapshot.revision + '.docx"',
    }
    if (request.method === "HEAD") return new Response(null, { headers: downloadHeaders })
    const logo = await resolveClientLogo(pool, scope, source.letterhead?.logoSha256)
    const archive = await writeDraftDocx(source.draft, source.letterhead,
      logo && { data: logo.png, width: logo.width, height: logo.height })
    const requestId = randomUUID()
    if (!await recordDocumentExport(pool, scope, source.snapshot, requestId, "word")) return new Response(null, { status: 404, headers })
    return new Response(archive, { headers: { ...downloadHeaders, "x-request-id": requestId } })
  } catch {
    return new Response(null, { status: 503, headers })
  }
}

export const HEAD = GET
