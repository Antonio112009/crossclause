// SPDX-License-Identifier: AGPL-3.0-only
export { accountPassword } from "../lib/account-password.ts"

export function accountEmail(value: unknown) {
  if (typeof value !== "string") return null
  const email = value.trim().toLowerCase()
  return email.length <= 254 && !email.includes("\0") && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    ? email : null
}

export function accountName(value: unknown) {
  if (typeof value !== "string") return null
  const name = value.trim()
  return name && name.length <= 160 && !name.includes("\0") ? name : null
}
