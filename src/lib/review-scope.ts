// SPDX-License-Identifier: AGPL-3.0-only
import type { ReviewDates } from "./review-dates.ts"

export function localReviewScope(governingLaw?: string | null, dates?: ReviewDates) {
  const execution = dates?.execution ?? null
  const assessment = dates?.assessment ?? null
  const datesNeeded = execution ? (assessment ? "neither" : "assessment") : (assessment ? "execution" : "both")
  const dateLabels = {
    neither: "", assessment: "assessment date", execution: "intended execution date",
    both: "intended execution date and assessment date",
  }
  const datesPrompt = `the ${dateLabels[datesNeeded]} for legal review.`
  const nextStep = governingLaw
    ? (datesNeeded === "neither" ? "pack" : "dates")
    : (datesNeeded === "neither" ? "law" : "lawAndDates")
  const nextInput = {
    dates: "Confirm " + datesPrompt,
    lawAndDates: "Choose the governing law and confirm " + datesPrompt,
    law: "Choose the governing law for legal review.",
    pack: "A legal pack is required to assess this scope.",
  }[nextStep]
  return { checks: "Contract structure", legalPack: "Unavailable", execution, assessment, nextInput, nextStep, datesNeeded }
}
