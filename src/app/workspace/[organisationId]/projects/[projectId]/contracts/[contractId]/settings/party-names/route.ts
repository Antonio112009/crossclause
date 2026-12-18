// SPDX-License-Identifier: AGPL-3.0-only
import { workspaceIdentity } from "@/app/_identity"
import { readTextVariableValue } from "@/lib/text-variables"
import { readContract } from "@/server/contracts"
import { validUuid } from "@/server/organisations"

const headers = { "cache-control": "private, no-store" }
const parties = ["ourParty", "otherParty"] as const

export type PartyNameOption = { field: typeof parties[number]; value: string; revision: number }

export async function GET(_request: Request, { params }: {
  params: Promise<{ organisationId: string; projectId: string; contractId: string }>
}) {
  const { organisationId, projectId, contractId } = await params
  if (![organisationId, projectId, contractId].every(validUuid)) return new Response(null, { status: 404, headers })
  const identity = await workspaceIdentity(organisationId)
  if (!identity) return new Response(null, { status: 503, headers })

  try {
    const contract = await readContract(identity.runtime.applicationPool, {
      organisationId, projectId, contractId, actorId: identity.actor.id,
    }, undefined, { requireEdit: true })
    if (!contract) return new Response(null, { status: 404, headers })
    const options: PartyNameOption[] = parties.flatMap(field => {
      const value = readTextVariableValue(contract.draftingBrief[field])
      return value ? [{ field, value, revision: contract.revision }] : []
    })
    return Response.json(options, { headers })
  } catch {
    return new Response(null, { status: 503, headers })
  }
}
