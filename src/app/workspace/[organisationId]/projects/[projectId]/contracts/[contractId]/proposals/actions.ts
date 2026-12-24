// SPDX-License-Identifier: AGPL-3.0-only
"use server"

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { writableOrganisationIdentity } from "@/app/_identity"
import type { ClauseNoteRange } from "@/lib/clause-notes"
import type { ProposalResult } from "@/lib/clause-proposals"
import type { ClauseId } from "@/lib/contract"
import { contractLink } from "@/lib/contract-links"
import { recordClauseProposal } from "@/server/clause-proposals"
import { readCurrentDraftingAnswer } from "@/server/drafting-decisions"
import { validUuid } from "@/server/organisations"

type ProposalFormStatus = Exclude<ProposalResult["status"], "saved"> | "answerChanged"

export async function saveClauseProposal(
  organisationId: string, projectId: string, contractId: string, clause: ClauseId, revision: number,
  range: ClauseNoteRange, original: string, id: string,
  answer: { question: string; id: string } | null, _previous: ProposalFormStatus | null, form: FormData,
): Promise<ProposalFormStatus> {
  if (![organisationId, projectId, contractId].every(validUuid)) return "invalid"
  const identity = await writableOrganisationIdentity(organisationId)
  if (!identity) return "unavailable"
  const references = form.getAll("reference")
  const notes = form.getAll("sourceNote")
  if (references.length !== notes.length) return "invalid"
  const scope = { organisationId, projectId, contractId, actorId: identity.actor.id }
  if (answer) {
    const current = await readCurrentDraftingAnswer(identity.runtime.applicationPool, scope, clause, answer).catch(() => undefined)
    if (current === undefined) return "unavailable"
    if (!current) return "answerChanged"
  }
  const result = await recordClauseProposal(identity.runtime.applicationPool, scope, {
    id, clause, revision, range, original, replacement: form.get("replacement"), reason: form.get("reason"),
    expectedEffect: form.get("expectedEffect"), scenario: form.get("scenario"),
    sources: references.map((reference, index) => ({ reference, note: notes[index] })),
  }).catch(() => ({ status: "unavailable" } as const))
  if (result.status !== "saved") return result.status
  const path = `/workspace/${organisationId}/projects/${projectId}/contracts/${contractId}/proposals`
  revalidatePath(path)
  redirect(contractLink(path, { clause, revision }) + "#proposal-" + result.number)
}
