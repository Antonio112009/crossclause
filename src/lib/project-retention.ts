// SPDX-License-Identifier: AGPL-3.0-only
export const projectRetentionFields = ["archiveDays", "discussionDays", "checkDays"] as const
export const projectRetentionMaxDays = 36_500

export type ProjectRetentionPeriods = Record<typeof projectRetentionFields[number], number | null>

export function validProjectRetentionPeriod(value: unknown): value is number | null {
  return value === null || (typeof value === "number" && Number.isInteger(value) &&
    value >= 1 && value <= projectRetentionMaxDays)
}

export function parseProjectRetention(form: FormData): ProjectRetentionPeriods | null {
  function period(field: typeof projectRetentionFields[number]) {
    const value = form.get(field)
    if (value === "") return null
    if (typeof value !== "string" || !/^[1-9]\d{0,4}$/.test(value)) return undefined
    const days = Number(value)
    return validProjectRetentionPeriod(days) ? days : undefined
  }

  const archiveDays = period("archiveDays")
  const discussionDays = period("discussionDays")
  const checkDays = period("checkDays")
  if (archiveDays === undefined || discussionDays === undefined || checkDays === undefined) return null
  return { archiveDays, discussionDays, checkDays }
}
