// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import { workspaceIdentity } from "@/app/_identity"
import { renderPrintDocument } from "@/lib/print-document"
import { readSession } from "@/server/auth"
import { readClientSnapshot } from "@/server/client-snapshot"
import { pdfRendererSocket, renderClientPdf } from "@/server/client-pdf"
import { recordDocumentExport } from "@/server/document-export-events"
import { letterheadLogoDataUrl, resolveClientLogo } from "@/server/letterhead-logo"
import { organisationSessionAccess } from "@/server/organisation-two-factor"
import { validUuid } from "@/server/organisations"

export const runtime = "nodejs"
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
    const socket = pdfRendererSocket()
    if (!socket) return new Response(null, { status: 503, headers })
    const downloadHeaders = {
      ...headers,
      "content-type": "application/pdf",
      "content-disposition": `attachment; filename="crossclause-draft-revision-${source.snapshot.revision}.pdf"`,
    }
    if (request.method === "HEAD") return new Response(null, { headers: downloadHeaders })
    const logo = await resolveClientLogo(pool, scope, source.letterhead?.logoSha256)
    const pdf = await renderClientPdf(renderPrintDocument(source.draft, source.letterhead, logo && letterheadLogoDataUrl(logo)), socket)
    if (!pdf) return new Response(null, { status: 503, headers })

    const session = await readSession(identity.runtime, request.headers)
    if (!session || session.user.id !== scope.actorId ||
        await organisationSessionAccess(identity.runtime, session, organisationId) !== "allowed") {
      return new Response(null, { status: 404, headers })
    }
    const requestId = randomUUID()
    if (!await recordDocumentExport(pool, scope, source.snapshot, requestId, "pdf")) return new Response(null, { status: 404, headers })
    return new Response(pdf, { headers: {
      ...downloadHeaders,
      "content-length": String(pdf.length),
      "x-request-id": requestId,
    } })
  } catch {
    return new Response(null, { status: 503, headers })
  }
}

export const HEAD = GET
