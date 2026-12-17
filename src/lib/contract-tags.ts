// SPDX-License-Identifier: AGPL-3.0-only
export const contractTagLimit = 40

export function contractTagLabel(raw: unknown) {
  if (typeof raw !== "string" || /[\u0000-\u001f\u007f]/.test(raw)) return null
  const label = raw.trim().normalize("NFC")
  return label && label.length <= contractTagLimit ? label : null
}
