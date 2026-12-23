// SPDX-License-Identifier: AGPL-3.0-only
import { workspaceIdentity, writableOrganisationIdentity } from "@/app/_identity"
import { referenceRelationship } from "@/lib/contract"
import { readLimitedBody } from "@/server/access-http"
import { confirmContractReference, linkContractClause, listContractReferences, listReferenceContracts,
  readReferenceDestination } from "@/server/contract-references"
import { reportFailure } from "@/server/diagnostics"
import { validUuid } from "@/server/organisations"

const headers = { "cache-control": "private, no-store" }
type Context = { params: Promise<{ organisationId: string; projectId: string; contractId: string }> }

const empty = (status: number) => new Response(null, { status, headers })

export async function GET(request: Request, { params }: Context) {
  const { organisationId, projectId, contractId } = await params
  if (![organisationId, projectId, contractId].every(validUuid)) return empty(404)
  const identity = await workspaceIdentity(organisationId)
  if (!identity) return empty(503)
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  const pool = identity.runtime.applicationPool
  const query = new URL(request.url).searchParams
  const target = { projectId: query.get("project") ?? "", contractId: query.get("contract") ?? "" }

  try {
    const result = query.has("contract") ? await readReferenceDestination(pool, scope, target)
      : query.has("contracts") ? await listReferenceContracts(pool, scope)
        : await listContractReferences(pool, scope)
    return result ? Response.json(result, { headers }) : empty(404)
  } catch (error) {
    reportFailure("request", error)
    return empty(503)
  }
}

export async function POST(request: Request, { params }: Context) {
  const { organisationId, projectId, contractId } = await params
  if (![organisationId, projectId, contractId].every(validUuid)) return empty(404)
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return empty(404)
  if (request.headers.get("content-type")?.split(";", 1)[0] !== "application/json") return empty(415)
  let input: Record<string, unknown>
  try {
    const parsed: unknown = JSON.parse(await readLimitedBody(request.body, 8192) ?? "")
    if (typeof parsed !== "object" || !parsed || Array.isArray(parsed)) return empty(400)
    input = parsed as Record<string, unknown>
  } catch {
    return empty(400)
  }
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  const pool = identity.runtime.applicationPool
  const { id, revision, clause, wording, target } = input
  if (typeof id !== "string" || typeof revision !== "number") return empty(400)

  try {
    if (input.action === "confirm" && typeof wording === "string") {
      return empty(await confirmContractReference(pool, scope, { id, revision, wording }) ? 204 : 409)
    }
    if (input.action === "link" && typeof clause === "string" && typeof wording === "string" && typeof target === "object" && target) {
      const { projectId: targetProject, contractId: targetContract } = target as Record<string, unknown>
      if (typeof targetProject !== "string" || typeof targetContract !== "string") return empty(400)
      return empty(await linkContractClause(pool, scope, {
        id, revision, clause, wording, projectId: targetProject, contractId: targetContract,
        relationship: referenceRelationship(input.relationship),
      }) ? 204 : 409)
    }
    return empty(400)
  } catch (error) {
    reportFailure("request", error)
    return empty(503)
  }
}
