// SPDX-License-Identifier: AGPL-3.0-only
import { parseCalendarDate } from "./calendar-date.ts"

export type ReviewDates = { execution: string | null; assessment: string | null }

export function parseReviewDates(rawExecution: unknown, rawAssessment: unknown): ReviewDates | undefined {
  const execution = parseCalendarDate(rawExecution)
  const assessment = parseCalendarDate(rawAssessment)
  if (execution !== undefined && assessment !== undefined) return { execution, assessment }
}
