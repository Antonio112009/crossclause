// SPDX-License-Identifier: AGPL-3.0-only
export function authRetrySeconds(value: string | null) {
  const seconds = value && /^\d+$/.test(value) ? Number(value) : 0
  return seconds > 0 && Number.isSafeInteger(seconds * 1000) ? seconds : 60
}
