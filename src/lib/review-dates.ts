// SPDX-License-Identifier: AGPL-3.0-only
export type ReviewDates = { execution: string | null; assessment: string | null }

function dateField(input: unknown) {
  if (input === null || input === "") return null
  if (typeof input !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(input) || input.startsWith("0000")) return undefined
  const date = new Date(input + "T00:00:00.000Z")
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === input ? input : undefined
}

export function parseReviewDates(rawExecution: unknown, rawAssessment: unknown): ReviewDates | undefined {
  const execution = dateField(rawExecution)
  const assessment = dateField(rawAssessment)
  if (execution !== undefined && assessment !== undefined) return { execution, assessment }
}
