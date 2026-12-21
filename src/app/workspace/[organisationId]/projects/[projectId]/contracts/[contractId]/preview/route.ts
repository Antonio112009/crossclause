// SPDX-License-Identifier: AGPL-3.0-only
import { workspaceIdentity } from "@/app/_identity"
import { contractRevisionNumber } from "@/lib/contract-links"
import { readClientRevision } from "@/server/client-snapshot"
import { letterheadLogoDataUrl, letterheadLogoResponse, resolveClientLogo } from "@/server/letterhead-logo"
import { listProjectLetterheads } from "@/server/letterheads"
import { validUuid } from "@/server/organisations"
import { printDocumentHeaders as headers, printDocumentResponse } from "@/server/print-response"

export async function GET(request: Request, { params }: {
  params: Promise<{ organisationId: string; projectId: string; contractId: string }>
}) {
  const { organisationId, projectId, contractId } = await params
  const query = new URL(request.url).searchParams
  const revision = contractRevisionNumber(query.get("revision"))
  const showLogo = query.get("asset") === "logo"
  const layout = query.get("layout")
  if (!revision || ![organisationId, projectId, contractId].every(validUuid)) return new Response(null, { status: 404, headers })
  const identity = await workspaceIdentity(organisationId)
  if (!identity) return new Response(null, { status: 503, headers })

  try {
    const pool = identity.runtime.applicationPool
    const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
    if (showLogo && layout !== null) return new Response(null, { status: 404, headers })
    const source = await readClientRevision(pool, scope, revision, { requireEdit: layout !== null })
    if (!source) return new Response(null, { status: 404, headers })
    if (request.method === "HEAD" && !showLogo && layout === null) return new Response(null, { headers })
    let letterhead = source.letterhead
    if (layout === "plain") letterhead = undefined
    else if (layout !== null) {
      const [id, inputVersion, extra] = layout.split(":")
      const version = contractRevisionNumber(inputVersion)
      if (!id || !validUuid(id) || !version || extra !== undefined) return new Response(null, { status: 404, headers })
      const [selected] = await listProjectLetterheads(pool, scope, { id, version })
      if (!selected) return new Response(null, { status: 404, headers })
      letterhead = selected
    }
    const logo = await resolveClientLogo(pool, scope, letterhead?.logoSha256, layout === null ? undefined : projectId)
    if (showLogo) return logo ? letterheadLogoResponse(logo) : new Response(null, { status: 404, headers })
    return printDocumentResponse(source.draft, letterhead, logo && letterheadLogoDataUrl(logo))
  } catch {
    return new Response(null, { status: 503, headers })
  }
}

export const HEAD = GET
