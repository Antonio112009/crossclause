// SPDX-License-Identifier: AGPL-3.0-only
import { randomUUID } from "node:crypto"
import { writableOrganisationIdentity } from "@/app/_identity"
import { contractRevisionNumber } from "@/lib/contract-links"
import { renderPrintDocument } from "@/lib/print-document"
import { readSession } from "@/server/auth"
import { pdfRendererSocket, renderClientPdf } from "@/server/client-pdf"
import { readClientRevision } from "@/server/client-snapshot"
import { recordDraftPdfPreparation } from "@/server/document-export-events"
import { letterheadLogoDataUrl, resolveClientLogo } from "@/server/letterhead-logo"
import { organisationSessionAccess } from "@/server/organisation-two-factor"
import { validUuid } from "@/server/organisations"
import { reportFailure } from "@/server/diagnostics"

export const runtime = "nodejs"
const headers = { "cache-control": "private, no-store", "x-content-type-options": "nosniff" }

export async function POST(request: Request, { params }: {
  params: Promise<{ organisationId: string; projectId: string; contractId: string }>
}) {
  const { organisationId, projectId, contractId } = await params
  const revision = contractRevisionNumber(new URL(request.url).searchParams.get("revision"))
  if (!revision || ![organisationId, projectId, contractId].every(validUuid)) return new Response(null, { status: 404, headers })
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return new Response(null, { status: 404, headers })
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }

  try {
    const pool = identity.runtime.applicationPool
    const source = await readClientRevision(pool, scope, revision)
    if (!source) return new Response(null, { status: 404, headers })
    const socket = pdfRendererSocket()
    if (!socket) return new Response(null, { status: 503, headers })
    const logo = await resolveClientLogo(pool, scope, source.letterhead?.logoSha256)
    const pdf = await renderClientPdf(renderPrintDocument(source.draft, source.letterhead, logo && letterheadLogoDataUrl(logo)), socket, request.signal)
    if (!pdf) return new Response(null, { status: 503, headers })

    const session = await readSession(identity.runtime, request.headers)
    if (request.signal.aborted || !session || session.user.id !== scope.actorId ||
        await organisationSessionAccess(identity.runtime, session, organisationId) !== "allowed") {
      return new Response(null, { status: 404, headers })
    }
    const requestId = randomUUID()
    if (!await recordDraftPdfPreparation(pool, scope, revision, requestId)) return new Response(null, { status: 404, headers })
    return new Response(pdf, { headers: {
      ...headers, "content-type": "application/pdf", "content-length": String(pdf.length),
      "content-disposition": `inline; filename="crossclause-draft-revision-${revision}.pdf"`,
      "x-request-id": requestId,
    } })
  } catch (error) {
    reportFailure("request", error)
    return new Response(null, { status: 503, headers })
  }
}
