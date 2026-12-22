// SPDX-License-Identifier: AGPL-3.0-only
import { workspaceIdentity } from "@/app/_identity"
import type { DraftingBrief } from "@/lib/drafting-brief"
import { readTextVariableValue } from "@/lib/text-variables"
import { readContract } from "@/server/contracts"
import { validUuid } from "@/server/organisations"
import { reportFailure } from "@/server/diagnostics"

const headers = { "cache-control": "private, no-store" }
type BriefTextField = Exclude<keyof DraftingBrief, "notApplicable">
export type BriefTextOption<Field extends BriefTextField> = { field: Field; value: string; revision: number }
export type BriefTextOptionsContext = { params: Promise<{ organisationId: string; projectId: string; contractId: string }> }

export async function readBriefTextOptions<Field extends BriefTextField>(
  { params }: BriefTextOptionsContext, fields: readonly Field[],
) {
  const { organisationId, projectId, contractId } = await params
  if (![organisationId, projectId, contractId].every(validUuid)) return new Response(null, { status: 404, headers })
  const identity = await workspaceIdentity(organisationId)
  if (!identity) return new Response(null, { status: 503, headers })

  try {
    const contract = await readContract(identity.runtime.applicationPool, {
      organisationId, projectId, contractId, actorId: identity.actor.id,
    }, undefined, { requireEdit: true })
    if (!contract) return new Response(null, { status: 404, headers })
    const options: BriefTextOption<Field>[] = fields.flatMap(field => {
      const value = readTextVariableValue(contract.draftingBrief[field])
      return value ? [{ field, value, revision: contract.revision }] : []
    })
    return Response.json(options, { headers })
  } catch (error) {
    reportFailure("request", error)
    return new Response(null, { status: 503, headers })
  }
}
