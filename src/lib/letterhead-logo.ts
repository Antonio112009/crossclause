// SPDX-License-Identifier: AGPL-3.0-only
export const letterheadLogoBytes = 256 * 1024
export const letterheadLogoDimension = 1024

const pngSignature = [137, 80, 78, 71, 13, 10, 26, 10]
const animatedPngChunks = new Set(["acTL", "fcTL", "fdAT"])

export function inspectStaticLetterheadPng(bytes: Uint8Array) {
  if (bytes.length < 33 || bytes.length > letterheadLogoBytes || !pngSignature.every((value, index) => bytes[index] === value)) return null
  const data = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const chunkType = (offset: number) => String.fromCharCode(bytes[offset + 4], bytes[offset + 5], bytes[offset + 6], bytes[offset + 7])
  if (data.getUint32(8) !== 13 || chunkType(8) !== "IHDR") return null
  const width = data.getUint32(16)
  const height = data.getUint32(20)
  if (width < 1 || height < 1 || width > letterheadLogoDimension || height > letterheadLogoDimension) return null
  const interlaced = bytes[28] === 1
  const compressed: Uint8Array[] = []
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = data.getUint32(offset)
    const type = chunkType(offset)
    const end = offset + length + 12
    if (end > bytes.length || animatedPngChunks.has(type)) return null
    if (interlaced && type === "IDAT") compressed.push(bytes.subarray(offset + 8, end - 4))
    if (type === "IEND") return end === bytes.length && length === 0 ? { width, height, interlaced, compressed } : null
    offset = end
  }
  return null
}

export function validLogoSha256(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value)
}

export type LetterheadLogoImage = { data: Uint8Array; width: number; height: number }

export function letterheadLogoSize(width: number, height: number) {
  const scale = Math.min(1, 159 / width, 68 / height)
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) }
}
