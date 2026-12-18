// SPDX-License-Identifier: AGPL-3.0-only
export const letterheadLogoBytes = 256 * 1024
export const letterheadLogoDimension = 1024

export function validLogoSha256(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value)
}

export type LetterheadLogoImage = { data: Uint8Array; width: number; height: number }

export function letterheadLogoSize(width: number, height: number) {
  const scale = Math.min(1, 159 / width, 68 / height)
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}
