// SPDX-License-Identifier: AGPL-3.0-only
export const passwordMinLength = 10
export const passwordMaxLength = 128

export function passwordChecks(value: string) {
  return {
    length: value.length >= passwordMinLength && value.length <= passwordMaxLength && !/[\r\n\x00]/.test(value),
    uppercase: /\p{Lu}/u.test(value),
    lowercase: /\p{Ll}/u.test(value),
    digit: /\p{Nd}/u.test(value),
    symbol: /[\p{P}\p{S}]/u.test(value),
  }
}

export function accountPassword(value: unknown): value is string {
  return typeof value === "string" && Object.values(passwordChecks(value)).every(Boolean)
}
