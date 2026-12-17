// SPDX-License-Identifier: AGPL-3.0-only
import type { ReviewDates } from "./review-dates.ts"

export function localReviewScope(governingLaw?: string | null, dates?: ReviewDates) {
  const execution = dates?.execution ?? null
  const assessment = dates?.assessment ?? null
  const outstandingDates = [!execution && "intended execution date", !assessment && "assessment date"].filter(Boolean).join(" and ")
  const datesPrompt = outstandingDates ? `the ${outstandingDates} for legal review.` : ""
  const nextInput = !governingLaw
    ? datesPrompt ? "Choose the governing law and confirm " + datesPrompt : "Choose the governing law for legal review."
    : datesPrompt ? "Confirm " + datesPrompt : "A legal pack is required to assess this scope."
  return { checks: "Contract structure", legalPack: "Unavailable", execution, assessment, nextInput }
}
