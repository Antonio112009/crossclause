// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { writableOrganisationIdentity } from "@/app/_identity"
import type { RationaleResult } from "@/lib/clause-rationale"
import type { ClauseId } from "@/lib/contract"
import { contractLink } from "@/lib/contract-links"
import { recordClauseRationale, type DraftingAnswerReference } from "@/server/clause-rationale"
import { validUuid } from "@/server/organisations"

export async function saveRationale(
  organisationId: string, projectId: string, contractId: string,
  clause: ClauseId, revision: number, changeRevision: number | null,
  id: string, replaces: string | null, decision: DraftingAnswerReference | null,
  _previous: RationaleResult | null, form: FormData,
): Promise<RationaleResult> {
  if (![organisationId, projectId, contractId].every(validUuid)) return "invalid"
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return "unavailable"
  const references = form.getAll("reference")
  const notes = form.getAll("sourceNote")
  if (references.length !== notes.length) return "invalid"
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  const sources = references.map((reference, position) => ({
    reference: typeof reference === "string" ? reference : "\u0000",
    note: typeof notes[position] === "string" ? notes[position] : "\u0000",
  }))
  const outcome = form.get("outcome")
  // A reason belongs to the save that changed the clause, even when later saves changed other clauses.
  const target = outcome === "change" && !decision && changeRevision ? changeRevision : revision
  const result = await recordClauseRationale(identity.runtime.applicationPool, scope, {
    clause, revision: target, id, replaces, decision: decision ?? undefined, outcome, reason: form.get("reason"), sources,
  }).catch(() => "unavailable" as const)
  if (result !== "saved") return result
  const path = `/workspace/${organisationId}/projects/${projectId}/contracts/${contractId}/rationale`
  revalidatePath(path)
  redirect(contractLink(path, { clause, revision }) + "#rationale-" + id)
}
